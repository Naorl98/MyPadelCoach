"""Estimate time offset between two clips by cross-correlating their audio envelopes.

Usage: python lab/align_audio.py A.mp4 B.mp4
Prints the global best lag (B relative to A) and windowed lags to detect edits.
"""
import subprocess
import sys
import numpy as np

from ffbin import FFMPEG

SR = 8000


def load(path):
    raw = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.int16).astype(np.float32) / 32768


def envelope(x, hop=80):  # 10 ms hops
    n = len(x) // hop
    e = np.sqrt((x[: n * hop].reshape(n, hop) ** 2).mean(1))
    e = np.log1p(e * 100)
    return (e - e.mean()) / (e.std() + 1e-9)


def best_lag(a, b, max_lag):
    best = (-1e9, 0)
    for lag in range(-max_lag, max_lag + 1):
        if lag >= 0:
            x, y = a[lag:], b[: len(a) - lag]
        else:
            x, y = a[: len(a) + lag], b[-lag:]
        m = min(len(x), len(y))
        if m < 50:
            continue
        c = float(np.dot(x[:m], y[:m]) / m)
        best = max(best, (c, lag))
    return best


a, b = load(sys.argv[1]), load(sys.argv[2])
ea, eb = envelope(a), envelope(b)
c, lag = best_lag(ea, eb, 500)
print(f"global: corr={c:.3f} lag={lag * 10} ms (positive: A content appears later than B)")
win = 500  # 5 s windows
for s in range(0, len(ea) - win, 250):
    seg = ea[s:s + win]
    bestw = (-1e9, 0)
    for lag2 in range(-100, 101):
        st = s - lag2
        if st < 0 or st + win > len(eb):
            continue
        cc = float(np.dot(seg, eb[st:st + win]) / win)
        bestw = max(bestw, (cc, lag2))
    print(f"  A {s / 100:5.1f}-{(s + win) / 100:5.1f}s  corr={bestw[0]:.3f} lag={bestw[1] * 10} ms")
