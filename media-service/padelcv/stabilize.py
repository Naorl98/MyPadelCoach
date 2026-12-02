"""Digital pan detection and removal.

Court-camera services export an "AI" version of a clip: a crop window that slides across the picture
of a fixed camera to follow the play. The image-to-floor mapping then changes every frame, so the
court cannot be calibrated on any single frame - but nothing about the camera moved. If every frame
is the previous one shifted by a few pixels (same scale, no rotation), the frames can be placed on
one canvas, which is the view of the fixed camera again. The court is calibrated on that canvas and
players are tracked in canvas coordinates.

This only applies when the evidence says so. A hand-held or physically panning camera changes scale,
rotates or shows parallax; any of these fails the checks below and the video is treated as moving,
exactly as before.

Evidence used:
  1. frame-to-frame similarity fits on tracked corners: scale ~ 1 and rotation ~ 0 in every step, most
     corners agree with the fit;
  2. after all frames are placed, sampled frames are matched against the assembled background again,
     independently of the chain of steps: they must land where the chain put them (no drift);
  3. the assembled background must look like each frame where they overlap.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Iterable, Iterator

import cv2
import numpy as np

MIN_PAN_FRAC = 0.04  # of the frame width/height: below this the picture is steady and the normal path applies
MAX_SCALE_DEV = 0.004  # 99th percentile of |scale - 1| per step
MAX_ROT_DEG = 0.15  # 99th percentile of |rotation| per step
MIN_INLIERS = 0.6  # median share of corners that agree with the fitted step
MAX_CLOSURE_PX = 1.5  # median correction when frames are re-matched against the background
MAX_RESIDUAL = 14.0  # median absolute grey difference between a frame and the background behind it
FILL = 114  # grey outside the visible window (what the detector is trained to ignore)


class NotAPan(Exception):
    """The picture is not a shifted crop of a fixed view. The message says which check failed."""


@dataclass
class Pan:
    offsets: list[list[int]]  # per frame: [x, y] of the frame's top-left corner on the canvas
    fps: float
    frame: tuple[int, int]  # (w, h) of the video
    canvas: tuple[int, int]  # (w, h) of the assembled view
    stats: dict

    def to_dict(self) -> dict:
        return {"offsets": self.offsets, "fps": self.fps, "frame": list(self.frame), "canvas": list(self.canvas), "stats": self.stats}

    @staticmethod
    def from_dict(d: dict) -> "Pan":
        return Pan(d["offsets"], d["fps"], tuple(d["frame"]), tuple(d["canvas"]), d.get("stats", {}))

    def at(self, t: float) -> tuple[int, int]:
        i = min(len(self.offsets) - 1, max(0, int(round(t * self.fps))))
        return self.offsets[i][0], self.offsets[i][1]

    def place(self, frame: np.ndarray, t: float) -> np.ndarray:
        """The frame on the canvas; everything outside the visible window is flat grey."""
        ox, oy = self.at(t)
        h, w = frame.shape[:2]
        out = np.full((self.canvas[1], self.canvas[0], 3), FILL, np.uint8)
        out[oy:oy + h, ox:ox + w] = frame
        return out


def _steps(frames: Iterable[tuple[float, np.ndarray]], progress: Callable[[float], None], n_exp: int):
    """Frame-to-frame motion. Returns cumulative shifts (float, frame 0 at the origin) and per-step statistics."""
    prev = None
    shifts = [(0.0, 0.0)]
    scale_dev, rot, inl = [], [], []
    for i, (_, f) in enumerate(frames):
        g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
        if prev is not None:
            p0 = cv2.goodFeaturesToTrack(prev, 400, 0.01, 8)
            if p0 is None or len(p0) < 40:
                raise NotAPan("too little static detail to follow the picture")
            p1, st, _ = cv2.calcOpticalFlowPyrLK(prev, g, p0, None, winSize=(21, 21), maxLevel=3)
            a, b = p0[st[:, 0] == 1].reshape(-1, 2), p1[st[:, 0] == 1].reshape(-1, 2)
            if len(a) < 40:
                raise NotAPan("too little static detail to follow the picture")
            M, mask = cv2.estimateAffinePartial2D(a, b, method=cv2.RANSAC, ransacReprojThreshold=1.0)
            if M is None or mask is None or mask.sum() < 30:
                raise NotAPan("consecutive frames are not related by one shift")
            m = mask[:, 0] == 1
            scale_dev.append(abs(float(np.hypot(M[0, 0], M[1, 0])) - 1))
            rot.append(abs(float(np.degrees(np.arctan2(M[1, 0], M[0, 0])))))
            inl.append(float(m.mean()))
            d = np.median((b - a)[m], axis=0)
            # the scene moved by d in the frame, so the window moved by -d over the scene
            shifts.append((shifts[-1][0] - float(d[0]), shifts[-1][1] - float(d[1])))
        prev = g
        if i % 30 == 0:
            progress(0.6 * i / max(n_exp, 1))
    return np.array(shifts), np.array(scale_dev), np.array(rot), np.array(inl)


def _background(sample: list[tuple[np.ndarray, int, int]], canvas: tuple[int, int], skip: np.ndarray | None = None) -> tuple[np.ndarray, np.ndarray]:
    """Median of the sampled frames on the canvas, in vertical strips. Returns (image, covered mask)."""
    cw, ch = canvas
    out = np.full((ch, cw, 3), FILL, np.uint8)
    seen = np.zeros((ch, cw), bool)
    strip = 32
    for x0 in range(0, cw, strip):
        x1 = min(cw, x0 + strip)
        stack, valid = [], []
        for f, ox, oy in sample:
            h, w = f.shape[:2]
            a, b = max(x0, ox), min(x1, ox + w)
            if b <= a:
                continue
            col = np.zeros((ch, x1 - x0, 3), np.uint8)
            ok = np.zeros((ch, x1 - x0), bool)
            col[oy:oy + h, a - x0:b - x0] = f[:, a - ox:b - ox]
            ok[oy:oy + h, a - x0:b - x0] = True if skip is None else ~skip[:, a - ox:b - ox]
            stack.append(col)
            valid.append(ok)
        if not stack:
            continue
        s = np.ma.array(np.stack(stack), mask=~np.repeat(np.stack(valid)[..., None], 3, axis=3))
        med = np.ma.median(s, axis=0)
        cov = np.stack(valid).any(axis=0)
        out[:, x0:x1][cov] = np.asarray(med.filled(FILL), np.uint8)[cov]
        seen[:, x0:x1] = cov
    return out, seen


def estimate(make_frames: Callable[[], Iterator[tuple[float, np.ndarray]]], fps: float, n_frames: int,
             progress: Callable[[float], None] | None = None) -> tuple[Pan, np.ndarray]:
    """Decide whether the video is a shifted crop of a fixed view. Returns (pan, background) or raises NotAPan.

    make_frames() must yield every frame of the video in order, as (t, BGR image); it is called twice.
    """
    progress = progress or (lambda f: None)
    shifts, scale_dev, rot, inl = _steps(make_frames(), progress, n_frames)
    n = len(shifts)
    if n < 10:
        raise NotAPan("video too short")
    first = next(iter(make_frames()))[1]
    h, w = first.shape[:2]
    span = shifts.max(0) - shifts.min(0)
    stats = {
        "pan_px": [round(float(span[0]), 1), round(float(span[1]), 1)],
        "scale_dev_p99": round(float(np.percentile(scale_dev, 99)), 5),
        "rotation_deg_p99": round(float(np.percentile(rot, 99)), 4),
        "inlier_share_median": round(float(np.median(inl)), 3),
    }
    if span[0] < MIN_PAN_FRAC * w and span[1] < MIN_PAN_FRAC * h:
        raise NotAPan("the picture does not pan")
    if stats["scale_dev_p99"] > MAX_SCALE_DEV:
        raise NotAPan(f"the picture changes scale between frames ({stats['scale_dev_p99']:.4f})")
    if stats["rotation_deg_p99"] > MAX_ROT_DEG:
        raise NotAPan(f"the picture rotates between frames ({stats['rotation_deg_p99']:.3f} deg)")
    if stats["inlier_share_median"] < MIN_INLIERS:
        raise NotAPan(f"the scene does not move as one plane ({stats['inlier_share_median']:.2f} of corners agree)")

    off = np.round(shifts - shifts.min(0)).astype(int)
    canvas = (int(w + off[:, 0].max()), int(h + off[:, 1].max()))
    # second pass: keep a spread of frames for the background and for the two independent checks
    keep = set(np.linspace(0, n - 1, min(n, 90)).round().astype(int).tolist())
    sample: list[tuple[np.ndarray, int, int]] = []
    for i, (_, f) in enumerate(make_frames()):
        if i in keep and i < n:
            sample.append((f.copy(), int(off[i, 0]), int(off[i, 1])))
        if i % 30 == 0:
            progress(0.6 + 0.3 * i / max(n_frames, 1))
    bg, _ = _background(sample, canvas)
    # A logo or watermark stays in one place of the frame while the scene slides underneath: its pixels barely
    # change over time in frame coordinates, yet disagree with the background most of the time. Leave them out.
    grey = np.stack([cv2.cvtColor(f, cv2.COLOR_BGR2GRAY).astype(np.int16) for f, _, _ in sample])
    bgg = cv2.cvtColor(bg, cv2.COLOR_BGR2GRAY).astype(np.int16)
    diff = np.stack([np.abs(grey[k] - bgg[oy:oy + h, ox:ox + w]) for k, (_, ox, oy) in enumerate(sample)])
    overlay = ((diff > 25).mean(0) >= 0.3) & (grey.std(0) < 12)
    overlay = cv2.dilate(overlay.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    stats["overlay_frac"] = round(float(overlay.mean()), 4)
    if 0 < overlay.mean() <= 0.15:
        bg2, seen = _background(sample, canvas, overlay)
        bg = np.where(seen[..., None], bg2, bg)
        bgg = cv2.cvtColor(bg, cv2.COLOR_BGR2GRAY).astype(np.int16)
    else:
        overlay[:] = False
    progress(0.95)

    # check 2: re-match sampled frames against the background, without using the chain of steps
    bgu = bgg.astype(np.uint8)
    corr, resid = [], []
    pad = 6
    for k in range(0, len(sample), max(1, len(sample) // 24)):
        f, ox, oy = sample[k]
        g = grey[k].astype(np.uint8)
        ys, xs = slice(h // 10, h - h // 4), slice(w // 8, w - w // 8)  # central part, away from borders and overlays
        tpl = g[ys, xs]
        x0, y0 = ox + xs.start - pad, oy + ys.start - pad
        x1, y1 = x0 + tpl.shape[1] + 2 * pad, y0 + tpl.shape[0] + 2 * pad
        if x0 < 0 or y0 < 0 or x1 > canvas[0] or y1 > canvas[1]:
            # at the border of the canvas the search window is clipped; shrink it on that side
            cx0, cy0, cx1, cy1 = max(0, x0), max(0, y0), min(canvas[0], x1), min(canvas[1], y1)
        else:
            cx0, cy0, cx1, cy1 = x0, y0, x1, y1
        win = bgu[cy0:cy1, cx0:cx1]
        if win.shape[0] < tpl.shape[0] or win.shape[1] < tpl.shape[1]:
            continue
        r = cv2.matchTemplate(win, tpl, cv2.TM_CCOEFF_NORMED)
        _, _, _, loc = cv2.minMaxLoc(r)
        corr.append(float(np.hypot(cx0 + loc[0] - (ox + xs.start), cy0 + loc[1] - (oy + ys.start))))
        d = diff[k][~overlay]
        resid.append(float(np.median(d)))
    stats["closure_px_median"] = round(float(np.median(corr)), 2) if corr else None
    stats["closure_px_max"] = round(float(np.max(corr)), 2) if corr else None
    stats["residual_grey_median"] = round(float(np.median(resid)), 2) if resid else None
    if not corr or stats["closure_px_median"] > MAX_CLOSURE_PX:
        raise NotAPan(f"frames do not land where the chain of shifts put them ({stats['closure_px_median']} px)")
    if stats["residual_grey_median"] > MAX_RESIDUAL:
        raise NotAPan(f"frames do not match the assembled view ({stats['residual_grey_median']} grey levels)")
    progress(1.0)
    return Pan(off.tolist(), fps, (w, h), canvas, stats), bg
