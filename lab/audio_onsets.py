"""Detect impulsive audio onsets (candidate racket/glass/floor impacts).

Sound alone cannot identify the hitter or the shot type; these are timing hints only.
Usage: python lab/audio_onsets.py VIDEO
"""
import subprocess
import sys
import numpy as np
from ffbin import FFMPEG

SR = 16000
raw = subprocess.run([FFMPEG, "-v", "error", "-i", sys.argv[1], "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
                     capture_output=True, check=True).stdout
x = np.frombuffer(raw, np.int16).astype(np.float32) / 32768
# high-pass by first difference emphasises sharp impacts
d = np.diff(x, prepend=0)
hop = 160  # 10 ms
n = len(d) // hop
e = np.sqrt((d[: n * hop].reshape(n, hop) ** 2).mean(1))
le = np.log(e + 1e-6)
base = np.array([np.median(le[max(0, i - 50): i + 50]) for i in range(n)])
z = le - base
peaks = [i for i in range(1, n - 1) if z[i] > 2.2 and z[i] >= z[i - 1] and z[i] >= z[i + 1]]
# non-max suppression 150 ms
keep = []
for p in sorted(peaks, key=lambda i: -z[i]):
    if all(abs(p - q) > 15 for q in keep):
        keep.append(p)
keep.sort()
print(f"{len(keep)} onsets")
print(" ".join(f"{p / 100:.2f}({z[p]:.1f})" for p in keep))
