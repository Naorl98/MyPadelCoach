"""Point (rally) boundary proposals.

Signals:
  * audio impact onsets (rally rhythm ~0.7-2 s between shots), and
  * player motion energy from tracks (players move fast during rallies, walk slowly between points).
A rally is a run of onsets with gaps < MAX_SHOT_GAP that overlaps elevated motion. Boundaries are
proposals for the user to confirm or edit; they are never treated as ground truth.
"""
from __future__ import annotations

import numpy as np

MAX_SHOT_GAP = 3.5  # s; longer silences end a rally (lobs + glass rarely exceed this)
PRE_ROLL = 1.5  # s before the first impact (serve preparation)
POST_ROLL = 2.0  # s after the last impact (ball dies / reaction)
MIN_IMPACTS = 3


def motion_energy(tracks: dict[str, list[dict]], duration: float, hz: float = 10.0) -> np.ndarray:
    """Mean image-space speed (body heights / s) of all tracked people, sampled at hz."""
    n = int(duration * hz) + 1
    acc, cnt = np.zeros(n), np.zeros(n)
    for pts in tracks.values():
        for a, b in zip(pts, pts[1:]):
            dt = b["t"] - a["t"]
            if dt <= 0 or dt > 0.5:
                continue
            ha = max(a["box"][3] - a["box"][1], 8)
            fa = np.array([(a["box"][0] + a["box"][2]) / 2, a["box"][3]])
            fb = np.array([(b["box"][0] + b["box"][2]) / 2, b["box"][3]])
            v = np.linalg.norm(fb - fa) / ha / dt
            i = int(b["t"] * hz)
            if i < n:
                acc[i] += min(v, 5)
                cnt[i] += 1
    e = np.where(cnt > 0, acc / np.maximum(cnt, 1), 0)
    k = int(hz)  # 1 s smoothing
    return np.convolve(e, np.ones(k) / k, mode="same")


def propose_points(onsets: list[dict], energy: np.ndarray, duration: float, hz: float = 10.0) -> list[dict]:
    ts = [o["t"] for o in onsets]
    clusters: list[list[float]] = []
    for t in ts:
        if clusters and t - clusters[-1][-1] <= MAX_SHOT_GAP:
            clusters[-1].append(t)
        else:
            clusters.append([t])
    active_thr = float(np.percentile(energy, 60)) if len(energy) else 0.0
    points = []
    for c in clusters:
        if len(c) < MIN_IMPACTS:
            continue
        s, e = max(0.0, c[0] - PRE_ROLL), min(duration, c[-1] + POST_ROLL)
        seg = energy[int(s * hz):int(e * hz) + 1]
        motion = float(seg.mean()) if len(seg) else 0.0
        conf = "high" if len(c) >= 5 and motion >= active_thr else "medium" if len(c) >= 4 else "low"
        points.append({"start": round(s, 2), "end": round(e, 2), "impacts": len(c), "confidence": conf,
                       "source": "auto"})
    # merge points separated by < 2 s (a single rally with a long lob/glass sequence)
    merged: list[dict] = []
    for p in points:
        if merged and p["start"] - merged[-1]["end"] < 2.0:
            merged[-1]["end"] = p["end"]
            merged[-1]["impacts"] += p["impacts"]
        else:
            merged.append(p)
    if not merged and duration <= 90:
        # short clip without a clear audio rhythm: treat the clip as one candidate point
        merged = [{"start": 0.0, "end": round(duration, 2), "impacts": len(ts), "confidence": "low", "source": "auto"}]
    return merged
