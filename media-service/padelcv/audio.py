"""Impulsive audio onsets: candidate racket / glass / floor impacts.

Timing hints only. A sound alone cannot establish the hitter, the shot type, or whether the ball was
in play (neighbouring courts are audible too). Validated on the sample clip: onsets coincided with
visible strikes within ~0.1 s where the strike was visible.
"""
from __future__ import annotations

import numpy as np


def onsets(x: np.ndarray, sr: int = 16000, z_thr: float = 2.2, min_gap: float = 0.15) -> list[dict]:
    if len(x) < sr // 2:
        return []
    d = np.diff(x, prepend=0.0)  # first difference ~ high-pass, emphasises sharp impacts
    hop = sr // 100
    n = len(d) // hop
    e = np.sqrt((d[: n * hop].reshape(n, hop) ** 2).mean(1))
    le = np.log(e + 1e-6)
    # rolling median baseline over +-0.5 s
    win = 50
    pad = np.pad(le, (win, win), mode="edge")
    from numpy.lib.stride_tricks import sliding_window_view
    base = np.median(sliding_window_view(pad, 2 * win + 1), axis=1)[:n]
    z = le - base
    cand = [i for i in range(1, n - 1) if z[i] > z_thr and z[i] >= z[i - 1] and z[i] >= z[i + 1]]
    keep: list[int] = []
    g = int(min_gap * 100)
    for p in sorted(cand, key=lambda i: -z[i]):
        if all(abs(p - q) > g for q in keep):
            keep.append(p)
    return [{"t": round(i / 100, 2), "strength": round(float(z[i]), 2)} for i in sorted(keep)]
