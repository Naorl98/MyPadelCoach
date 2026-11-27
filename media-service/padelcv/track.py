"""Multi-object tracking of players.

ByteTrack-style two-stage association (high-confidence detections first, then low-confidence ones to
keep tracks alive through partial occlusion), constant-velocity prediction, and an appearance
histogram per track used for post-hoc tracklet stitching across short gaps (occlusions, frame edges).
Track IDs are neutral per-video integers; the user maps them to people later.
"""
from __future__ import annotations

from dataclasses import dataclass, field

import cv2
import numpy as np
from scipy.optimize import linear_sum_assignment

from .detect import Det


def iou(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """IoU matrix between boxes a (N,4) and b (M,4)."""
    if len(a) == 0 or len(b) == 0:
        return np.zeros((len(a), len(b)))
    x1 = np.maximum(a[:, None, 0], b[None, :, 0])
    y1 = np.maximum(a[:, None, 1], b[None, :, 1])
    x2 = np.minimum(a[:, None, 2], b[None, :, 2])
    y2 = np.minimum(a[:, None, 3], b[None, :, 3])
    inter = np.clip(x2 - x1, 0, None) * np.clip(y2 - y1, 0, None)
    aa = (a[:, 2] - a[:, 0]) * (a[:, 3] - a[:, 1])
    bb = (b[:, 2] - b[:, 0]) * (b[:, 3] - b[:, 1])
    return inter / (aa[:, None] + bb[None, :] - inter + 1e-9)


def appearance(frame: np.ndarray, box) -> np.ndarray | None:
    """Normalised HSV histogram of the torso region (upper-middle of the box)."""
    x1, y1, x2, y2 = [int(round(v)) for v in box]
    h, w = y2 - y1, x2 - x1
    if h < 12 or w < 5:
        return None
    ty1, ty2 = y1 + int(0.15 * h), y1 + int(0.55 * h)
    tx1, tx2 = x1 + int(0.2 * w), x2 - int(0.2 * w)
    H, W = frame.shape[:2]
    ty1, ty2, tx1, tx2 = max(0, ty1), min(H, ty2), max(0, tx1), min(W, tx2)
    if ty2 - ty1 < 3 or tx2 - tx1 < 3:
        return None
    hsv = cv2.cvtColor(frame[ty1:ty2, tx1:tx2], cv2.COLOR_BGR2HSV)
    hist = cv2.calcHist([hsv], [0, 1], None, [12, 8], [0, 180, 0, 256]).flatten()
    s = hist.sum()
    return hist / s if s > 0 else None


def hist_sim(a, b) -> float:
    if a is None or b is None:
        return 0.0
    return float(np.sum(np.sqrt(a * b)))  # Bhattacharyya coefficient, 1 = identical


@dataclass
class Track:
    id: int
    box: np.ndarray
    vel: np.ndarray = field(default_factory=lambda: np.zeros(4))
    hits: int = 1
    misses: int = 0
    hist: np.ndarray | None = None
    last_t: float = 0.0

    def predict(self) -> np.ndarray:
        return self.box + self.vel * (self.misses + 1)


class Tracker:
    def __init__(self, high: float = 0.45, low: float = 0.15, max_age: int = 15, min_iou: float = 0.1):
        self.high, self.low, self.max_age, self.min_iou = high, low, max_age, min_iou
        self.tracks: list[Track] = []
        self.next_id = 1

    def _match(self, tracks: list[Track], dets: list[Det], frame_diag: float):
        if not tracks or not dets:
            return [], list(range(len(tracks))), list(range(len(dets)))
        P = np.array([t.predict() for t in tracks])
        D = np.array([[d.x1, d.y1, d.x2, d.y2] for d in dets])
        I = iou(P, D)
        pf = np.c_[(P[:, 0] + P[:, 2]) / 2, P[:, 3]]
        df = np.c_[(D[:, 0] + D[:, 2]) / 2, D[:, 3]]
        dist = np.linalg.norm(pf[:, None] - df[None], axis=2)
        ph = np.maximum(P[:, 3] - P[:, 1], 8)
        nd = dist / ph[:, None]  # foot distance in units of the track's body height
        cost = (1 - I) + 0.5 * np.minimum(nd, 3)
        gate = (I >= self.min_iou) | (nd < 0.6)
        cost[~gate] = 1e6
        r, c = linear_sum_assignment(cost)
        matches, ut, ud = [], set(range(len(tracks))), set(range(len(dets)))
        for i, j in zip(r, c):
            if cost[i, j] < 1e5:
                matches.append((i, j))
                ut.discard(i)
                ud.discard(j)
        return matches, sorted(ut), sorted(ud)

    def update(self, dets: list[Det], frame: np.ndarray, t: float) -> list[tuple[int, Det]]:
        diag = float(np.hypot(*frame.shape[:2]))
        hi = [d for d in dets if d.conf >= self.high]
        lo = [d for d in dets if self.low <= d.conf < self.high]
        out: list[tuple[int, Det]] = []
        m1, ut, ud = self._match(self.tracks, hi, diag)
        for i, j in m1:
            self._apply(self.tracks[i], hi[j], frame, t)
            out.append((self.tracks[i].id, hi[j]))
        rest = [self.tracks[i] for i in ut]
        m2, ut2, _ = self._match(rest, lo, diag)
        for i, j in m2:
            self._apply(rest[i], lo[j], frame, t)
            out.append((rest[i].id, lo[j]))
        matched_ids = {tid for tid, _ in out}
        for tr in self.tracks:
            if tr.id not in matched_ids:
                tr.misses += 1
        for j in ud:
            d = hi[j]
            tr = Track(self.next_id, np.array([d.x1, d.y1, d.x2, d.y2]), hist=appearance(frame, [d.x1, d.y1, d.x2, d.y2]), last_t=t)
            self.next_id += 1
            self.tracks.append(tr)
            out.append((tr.id, d))
        self.tracks = [tr for tr in self.tracks if tr.misses <= self.max_age]
        return out

    @staticmethod
    def _apply(tr: Track, d: Det, frame: np.ndarray, t: float):
        nb = np.array([d.x1, d.y1, d.x2, d.y2])
        steps = tr.misses + 1
        tr.vel = 0.6 * tr.vel + 0.4 * (nb - tr.box) / steps
        tr.box = nb
        tr.hits += 1
        tr.misses = 0
        tr.last_t = t
        h = appearance(frame, nb)
        if h is not None:
            tr.hist = h if tr.hist is None else 0.85 * tr.hist + 0.15 * h


def stitch(tracklets: dict[int, list[dict]], hists: dict[int, np.ndarray | None], max_gap: float = 2.5,
           min_sim: float = 0.6) -> dict[int, int]:
    """Greedy stitching of tracklets that end/start close in time and image space with similar appearance.

    tracklets: id -> list of {"t", "box"} sorted by t. Returns mapping old_id -> merged_id.
    """
    ids = sorted(tracklets, key=lambda k: tracklets[k][0]["t"])
    parent = {i: i for i in ids}

    def root(i):
        while parent[i] != i:
            i = parent[i]
        return i

    ends = {i: tracklets[i][-1] for i in ids}
    used_heads: set[int] = set()
    spans = {i: (tracklets[i][0]["t"], tracklets[i][-1]["t"]) for i in ids}

    def chain_overlaps(r, b):
        b0, b1 = spans[b]
        return any(root(m) == r and not (spans[m][1] < b0 or spans[m][0] > b1) for m in ids if m != b)

    for a in ids:
        ea = ends[a]
        best, best_score = None, 0.0
        for b in ids:
            if b == a or b in used_heads or root(b) == root(a):
                continue
            sb = tracklets[b][0]
            gap = sb["t"] - ea["t"]
            if gap <= 0 or gap > max_gap or chain_overlaps(root(a), b):
                continue
            # overlap check: b must not coexist with any member of a's chain at the same time
            bx, ax = sb["box"], ea["box"]
            h = max(ax[3] - ax[1], 8)
            fd = np.hypot((bx[0] + bx[2] - ax[0] - ax[2]) / 2, bx[3] - ax[3]) / h
            if fd > 1.0 + 1.5 * gap:
                continue
            sim = hist_sim(hists.get(a), hists.get(b))
            if sim < min_sim:
                continue
            score = sim - 0.1 * fd - 0.05 * gap
            if score > best_score:
                best, best_score = b, score
        if best is not None:
            parent[root(best)] = root(a)
            used_heads.add(best)
    return {i: root(i) for i in ids}
