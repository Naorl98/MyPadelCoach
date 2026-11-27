"""Camera / crop motion analysis.

Court calibration is only valid while the image-to-floor mapping is unchanged. Court-camera exports
with an automatic "AI" crop, handheld phone footage and edited clips change that mapping. We estimate
a similarity transform between sampled frames (ORB + RANSAC on the static scene) and split the video
into *static segments*. Each static segment can be calibrated separately; moving spans are flagged so
court-coordinate metrics are suppressed there.
"""
from __future__ import annotations

from dataclasses import dataclass, asdict

import cv2
import numpy as np


@dataclass
class CameraSegment:
    start: float
    end: float
    static: bool
    max_shift_px: float  # largest displacement relative to the segment reference (full-res pixels)
    max_scale_change: float

    def to_dict(self):
        return asdict(self)


def _sim(a: np.ndarray, b: np.ndarray, orb, bf):
    ka, da = orb.detectAndCompute(a, None)
    kb, db = orb.detectAndCompute(b, None)
    if da is None or db is None or len(ka) < 15 or len(kb) < 15:
        return None
    m = bf.match(da, db)
    if len(m) < 15:
        return None
    pa = np.float32([ka[x.queryIdx].pt for x in m])
    pb = np.float32([kb[x.trainIdx].pt for x in m])
    M, inl = cv2.estimateAffinePartial2D(pa, pb, method=cv2.RANSAC, ransacReprojThreshold=2.0)
    if M is None or inl is None or inl.sum() < 12:
        return None
    return M


def analyse(samples: list[tuple[float, np.ndarray]], full_width: int, shift_tol: float = 0.012,
            scale_tol: float = 0.015, min_static: float = 3.0) -> list[CameraSegment]:
    """samples: (t, gray downscaled frame) at a few fps. Returns ordered segments covering the video."""
    if not samples:
        return []
    orb = cv2.ORB_create(1500)
    bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
    sw = samples[0][1].shape[1]
    to_full = full_width / sw
    tol_px = shift_tol * sw
    segs: list[CameraSegment] = []
    ref_t, ref = samples[0]
    cur_shift, cur_scale = 0.0, 0.0
    moving_start = None
    seg_start = ref_t
    last_t = ref_t

    def close_static(end_t):
        nonlocal segs
        segs.append(CameraSegment(seg_start, end_t, True, round(cur_shift * to_full, 1), round(cur_scale, 4)))

    for t, g in samples[1:]:
        M = _sim(ref, g, orb, bf)
        if M is None:
            ok, shift, scl = False, 1e9, 1.0
        else:
            scale = float(np.sqrt(abs(np.linalg.det(M[:, :2]))))
            # displacement of the frame corners
            h, w = g.shape
            corners = np.float32([[0, 0], [w, 0], [0, h], [w, h]])
            moved = corners @ M[:, :2].T + M[:, 2]
            shift = float(np.max(np.linalg.norm(moved - corners, axis=1)))
            scl = abs(scale - 1)
            ok = shift <= tol_px and scl <= scale_tol
        if ok:
            cur_shift, cur_scale = max(cur_shift, shift), max(cur_scale, scl)
        else:
            # camera moved: end current static segment at the last good sample, re-anchor here
            close_static(last_t)
            seg_start = t
            ref = g
            cur_shift, cur_scale = 0.0, 0.0
        last_t = t
    close_static(samples[-1][0])
    # merge: segments shorter than min_static are treated as moving spans
    out: list[CameraSegment] = []
    for s in segs:
        static = (s.end - s.start) >= min_static
        s = CameraSegment(s.start, s.end, static, s.max_shift_px, s.max_scale_change)
        if out and not out[-1].static and not static:
            out[-1] = CameraSegment(out[-1].start, s.end, False, max(out[-1].max_shift_px, s.max_shift_px),
                                    max(out[-1].max_scale_change, s.max_scale_change))
        else:
            out.append(s)
    return out
