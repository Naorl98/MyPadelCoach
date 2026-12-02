"""A cue for live play: is something small and fast flying over the court?

This is not ball tracking and no ball position is kept or reported. Per frame it counts small blobs that
  * changed against both the previous and the next frame (three-frame difference: a passing object, not a
    lighting change or something that stopped),
  * lie over the calibrated court in the picture, or just above it where an airborne ball appears,
  * are outside every tracked person's box (limbs and rackets move fast too), and
  * have a partner blob in the next frame at a plausible flight distance.
The result is a rate per time step. Whether that rate separates play from pauses is an empirical question
(lab/ball_cue.py scores it on annotated clips); nothing here decides that a rally was played.
"""
from __future__ import annotations

import json
import os

import cv2
import numpy as np

from .calibration import Calibration
from .media import PLAYBACK_FPS, iter_frames
from .stabilize import Pan

DIFF_THR = 18  # grey levels
MIN_AREA, MAX_AREA = 2, 60  # px at 512-px picture height; scaled with the picture
MIN_STEP, MAX_STEP = 2.0, 0.09  # px, and fraction of the picture height, between consecutive frames


def _court_mask(cal: Calibration, w: int, h: int, lift: float = 0.14) -> np.ndarray:
    y1 = min(20.0, cal.visible_y_range[1])
    edge = [(x, 0.0) for x in np.linspace(0, 10, 12)] + [(10.0, y) for y in np.linspace(0, y1, 24)] + \
           [(x, y1) for x in np.linspace(10, 0, 12)] + [(0.0, y) for y in np.linspace(y1, 0, 24)]
    p = cal.court_to_image(np.array(edge)).astype(np.int32)
    m = np.zeros((h, w), np.uint8)
    cv2.fillPoly(m, [p], 255)
    up = np.zeros_like(m)
    cv2.fillPoly(up, [p - np.array([0, int(lift * h)])], 255)
    return cv2.bitwise_or(m, up)


def flight_rate(workdir: str, step: float = 0.5) -> dict:
    """{"t": [...], "rate": [...]}: flying-blob pairs per second in each step, from a processed work directory."""
    def load(name):
        with open(os.path.join(workdir, name)) as f:
            return json.load(f)

    inp = load("analysis_input.json")
    w, h, dur = inp["video"]["width"], inp["video"]["height"], inp["video"]["duration"]
    cals = load("calibrate.done.json")
    pan = Pan.from_dict(load("stabilize.done.json")["pan"]) if cals.get("stabilized") else None
    cal = next((Calibration.from_dict(c["calibration"]) for c in cals["calibrations"] if c.get("calibration") and c["calibration"].get("valid")), None)
    n = int(dur / step) + 1
    out = {"t": [round(i * step, 2) for i in range(n)], "rate": [0.0] * n, "calibrated": cal is not None}
    if cal is None:
        return out
    cw, ch = pan.canvas if pan else (w, h)
    court = _court_mask(cal, cw, ch)
    scale = h / 512.0
    a0, a1 = MIN_AREA * scale * scale, MAX_AREA * scale * scale
    # people, in the coordinates of the video, at the tracking rate
    boxes: dict[int, list[list[float]]] = {}
    hz = inp.get("sampling_hz", 10)
    for tr in inp["tracks"]:
        for r in tr["frames"]:
            boxes.setdefault(int(round(r[0] * hz)), []).append(r[1:5])
    counts = np.zeros(n)
    prev_g = cur_g = None
    prev_pts: list[tuple[float, float]] = []
    cur_t = 0.0
    cur_off = (0, 0)
    kernel = np.ones((3, 3), np.uint8)

    def candidates(a, b, c, off, t):
        """Blobs in frame b (video coordinates) that differ from both neighbours a and c."""
        d = cv2.bitwise_and(cv2.absdiff(b, a), cv2.absdiff(b, c))
        m = (d > DIFF_THR).astype(np.uint8) * 255
        ox, oy = off
        m = cv2.bitwise_and(m, court[oy:oy + h, ox:ox + w])
        for x1, y1, x2, y2 in boxes.get(int(round(t * hz)), []):
            px, py = 0.35 * (x2 - x1) + 6, 0.2 * (y2 - y1) + 6
            m[max(0, int(y1 - py)):int(y2 + py) + 1, max(0, int(x1 - px)):int(x2 + px) + 1] = 0
        m = cv2.dilate(m, kernel)
        k, _, stats, cent = cv2.connectedComponentsWithStats(m, connectivity=8)
        return [(cent[i][0] + ox, cent[i][1] + oy) for i in range(1, k) if a0 <= stats[i, cv2.CC_STAT_AREA] / 2.2 <= a1]

    def aligned(g, off, ref_off):
        """g shifted into the frame of ref_off (a sliding crop moves the scene between frames)."""
        dx, dy = off[0] - ref_off[0], off[1] - ref_off[1]
        if dx == 0 and dy == 0:
            return g
        return cv2.warpAffine(g, np.float32([[1, 0, dx], [0, 1, dy]]), (w, h), borderMode=cv2.BORDER_REPLICATE)

    hist: list[tuple[float, np.ndarray, tuple[int, int]]] = []
    for t, f in iter_frames(os.path.join(workdir, "playback.mp4"), w, h, fps=PLAYBACK_FPS):
        g = cv2.GaussianBlur(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), (3, 3), 0)
        hist.append((t, g, pan.at(t) if pan else (0, 0)))
        if len(hist) < 3:
            continue
        (ta, ga, oa), (tb, gb, ob), (tc, gc, oc) = hist[-3:]
        hist = hist[-2:]
        pts = candidates(aligned(ga, oa, ob), gb, aligned(gc, oc, ob), ob, tb)
        if len(pts) <= 12:  # a frame full of "balls" is a glitch or a crowd, not a flight
            lim = MAX_STEP * h
            pairs = sum(1 for (x, y) in pts if any(MIN_STEP <= np.hypot(x - u, y - v) <= lim for u, v in prev_pts))
            i = int(tb / step)
            if i < n:
                counts[i] += min(pairs, 2)
            prev_pts = pts
        else:
            prev_pts = []
    out["rate"] = [round(float(c / step), 2) for c in counts]
    return out
