"""Check whether a cropped export shows the same moments as the wide original.

For sampled frames of the crop, register the crop onto the wide view with ORB+RANSAC homography
(static court/fence provides features), then compare the warped crop with wide frames at candidate
times. Moving players dominate the residual, so the best-matching time reveals synchronisation.

Usage: python lab/align_visual.py WIDE.mp4 CROP.mp4
"""
import sys
import cv2
import numpy as np


def read_all(path, scale_w=None):
    cap = cv2.VideoCapture(path)
    frames = []
    while True:
        ok, f = cap.read()
        if not ok:
            break
        if scale_w:
            f = cv2.resize(f, (scale_w, int(f.shape[0] * scale_w / f.shape[1])))
        frames.append(f)
    return frames, cap.get(cv2.CAP_PROP_FPS)


wide, fps = read_all(sys.argv[1])
crop, fps2 = read_all(sys.argv[2])
orb = cv2.ORB_create(4000)
bf = cv2.BFMatcher(cv2.NORM_HAMMING, crossCheck=True)
wg = [cv2.cvtColor(f, cv2.COLOR_BGR2GRAY) for f in wide]
# background reference: median of wide frames removes players
bg = np.median(np.stack(wg[::15]), axis=0).astype(np.uint8)
kw, dw = orb.detectAndCompute(bg, None)

print("crop_t  inliers  scale  best_wide_t  delta  residual(best)  residual(same_t)")
for i in range(0, len(crop), 30):
    g = cv2.cvtColor(crop[i], cv2.COLOR_BGR2GRAY)
    kc, dc = orb.detectAndCompute(g, None)
    if dc is None:
        continue
    m = bf.match(dc, dw)
    if len(m) < 12:
        print(f"{i / fps2:6.2f}  too few matches")
        continue
    src = np.float32([kc[x.queryIdx].pt for x in m])
    dst = np.float32([kw[x.trainIdx].pt for x in m])
    H, mask = cv2.findHomography(src, dst, cv2.RANSAC, 4.0)
    if H is None:
        print(f"{i / fps2:6.2f}  no homography")
        continue
    inl = int(mask.sum())
    h, w = wg[0].shape
    warped = cv2.warpPerspective(g, H, (w, h))
    valid = cv2.warpPerspective(np.full_like(g, 255), H, (w, h)) > 0
    valid = cv2.erode(valid.astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    scale = np.sqrt(abs(np.linalg.det(H[:2, :2])))
    best = (1e9, None)
    res_same = None
    for j in range(max(0, i - 300), min(len(wg), i + 300), 2):
        d = np.abs(warped.astype(np.int16) - wg[j].astype(np.int16))[valid]
        r = float(np.mean(d))
        if j == min(i, len(wg) - 1) or j == i - 1:
            res_same = r
        best = min(best, (r, j))
    print(f"{i / fps2:6.2f}  {inl:5d}  {scale:5.2f}  {best[1] / fps:8.2f}  {(best[1] - i) / fps:+6.2f}  {best[0]:8.2f}  {res_same}")
