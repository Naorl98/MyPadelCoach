"""Run the pan stabiliser on a video; optionally compare the assembled view with the fixed-camera original.

Usage: python lab/stabilize_check.py PANNED_VIDEO OUT_PNG [ORIGINAL_VIDEO]

With ORIGINAL_VIDEO (the uncropped recording of the same moment) the assembled background is compared with
the original's median frame: the scale between them is searched, then the two are aligned by one shift and
the remaining difference is printed. Everything stays on this machine; OUT_PNG belongs in lab/out (git-ignored).
"""
import os
import sys
import time

import cv2
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "media-service"))
from padelcv.media import PLAYBACK_FPS, iter_frames  # noqa: E402
from padelcv.stabilize import NotAPan, estimate  # noqa: E402

src = sys.argv[1]
cap = cv2.VideoCapture(src)
w, h, n = int(cap.get(3)), int(cap.get(4)), int(cap.get(7))
t0 = time.time()
try:
    pan, bg = estimate(lambda: iter_frames(src, w, h, fps=PLAYBACK_FPS), PLAYBACK_FPS, n)
except NotAPan as e:
    print("not a pan:", e)
    sys.exit(0)
print(f"{time.time() - t0:.1f}s  frame {pan.frame}  canvas {pan.canvas}")
print(pan.stats)
cv2.imwrite(sys.argv[2], bg)
if len(sys.argv) > 3:
    c2 = cv2.VideoCapture(sys.argv[3])
    fr = []
    for i in range(0, int(c2.get(7)), 20):
        c2.set(1, i)
        ok, f = c2.read()
        if ok:
            fr.append(f)
    ref = cv2.cvtColor(np.median(np.stack(fr), 0).astype(np.uint8), cv2.COLOR_BGR2GRAY)
    g = cv2.cvtColor(bg, cv2.COLOR_BGR2GRAY)
    best = None
    for s in np.arange(1.20, 1.45, 0.002):
        r = cv2.resize(ref, None, fx=s, fy=s, interpolation=cv2.INTER_CUBIC)
        if r.shape[0] < g.shape[0] - 8 or r.shape[1] < g.shape[1] - 8:
            continue
        tpl = g[40:g.shape[0] - 40, 40:g.shape[1] - 40]
        if tpl.shape[0] > r.shape[0] or tpl.shape[1] > r.shape[1]:
            continue
        m = cv2.matchTemplate(r, tpl, cv2.TM_CCOEFF_NORMED)
        _, v, _, loc = cv2.minMaxLoc(m)
        if best is None or v > best[0]:
            best = (v, s, loc, r)
    v, s, loc, r = best
    part = r[loc[1]:loc[1] + g.shape[0] - 80, loc[0]:loc[0] + g.shape[1] - 80].astype(int)
    d = np.abs(part - g[40:g.shape[0] - 40, 40:g.shape[1] - 40].astype(int))
    print(f"vs original: scale {s:.3f}  correlation {v:.3f}  median |diff| {np.median(d):.1f}  p90 {np.percentile(d, 90):.1f} grey levels")
