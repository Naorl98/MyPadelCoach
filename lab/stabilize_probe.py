"""Is a moving picture a digital pan of a fixed camera? Probe: frame-to-frame similarity transform.

For each consecutive frame pair, tracks corner features (LK) and fits a similarity transform with RANSAC.
Prints how far scale and rotation depart from 1 and 0, the accumulated pan range, and the inlier share.
A pure digital pan gives scale ~ 1, rotation ~ 0 everywhere. Reads the video only; writes nothing.

Usage: python lab/stabilize_probe.py VIDEO
"""
import sys

import cv2
import numpy as np

cap = cv2.VideoCapture(sys.argv[1])
ok, f = cap.read()
prev = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
h, w = prev.shape
mask = np.full((h, w), 255, np.uint8)
mask[int(h * 0.78):, :] = 0  # overlays (logo, watermark) sit in the bottom band and do not move with the scene
scales, rots, inl, dx, dy = [], [], [], [0.0], [0.0]
while True:
    ok, f = cap.read()
    if not ok:
        break
    g = cv2.cvtColor(f, cv2.COLOR_BGR2GRAY)
    p0 = cv2.goodFeaturesToTrack(prev, 400, 0.01, 8, mask=mask)
    p1, st, _ = cv2.calcOpticalFlowPyrLK(prev, g, p0, None, winSize=(21, 21), maxLevel=3)
    a, b = p0[st[:, 0] == 1].reshape(-1, 2), p1[st[:, 0] == 1].reshape(-1, 2)
    M, inliers = cv2.estimateAffinePartial2D(a, b, method=cv2.RANSAC, ransacReprojThreshold=1.0)
    s = float(np.hypot(M[0, 0], M[1, 0]))
    scales.append(s)
    rots.append(float(np.degrees(np.arctan2(M[1, 0], M[0, 0]))))
    inl.append(float(inliers.mean()))
    d = np.median((b - a)[inliers[:, 0] == 1], axis=0)
    dx.append(dx[-1] + float(d[0]))
    dy.append(dy[-1] + float(d[1]))
    prev = g
sc, ro = np.array(scales), np.array(rots)
print(f"frames {len(sc) + 1}  size {w}x{h}")
print(f"scale  median {np.median(sc):.5f}  p1 {np.percentile(sc, 1):.5f}  p99 {np.percentile(sc, 99):.5f}  cumulative {np.prod(sc):.4f}")
print(f"rot    median {np.median(ro):.4f} deg  |p99| {np.percentile(np.abs(ro), 99):.4f}")
print(f"inlier share  median {np.median(inl):.2f}  min {np.min(inl):.2f}")
print(f"pan x  {min(dx):.1f} .. {max(dx):.1f} px   pan y {min(dy):.1f} .. {max(dy):.1f} px")
print("x every 30 frames:", [round(v) for v in dx[::30]])
print("y every 30 frames:", [round(v) for v in dy[::30]])
