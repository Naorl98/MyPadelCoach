"""Project detection tracks onto court coordinates and plot position-vs-time for review.

Usage: python lab/project_tracks.py DETS.json CALIB.json OUT_PREFIX
"""
import json
import sys
import cv2
import numpy as np

dets = json.load(open(sys.argv[1]))
cal = json.load(open(sys.argv[2]))
out = sys.argv[3]
H = np.array(cal["H_world_to_undist"])
Hinv = np.linalg.inv(H)
k1, (cx, cy), norm = cal["k1"], cal["center"], cal["norm"]
W, Himg = cal["image_size"]


def to_court(px):
    p = np.asarray(px, float)
    xn, yn = (p[:, 0] - cx) / norm, (p[:, 1] - cy) / norm
    f = 1 + k1 * (xn * xn + yn * yn)
    u = np.stack([xn * f * norm + cx, yn * f * norm + cy], 1)
    return cv2.perspectiveTransform(u[None], Hinv)[0]


tracks = {}
for fr in dets["frames"]:
    for d in fr["dets"]:
        x1, y1, x2, y2 = d["box"]
        foot = ((x1 + x2) / 2, y2)
        cut = y2 >= Himg - 3
        c = to_court([foot])[0]
        tracks.setdefault(d["id"], []).append((fr["t"], float(c[0]), float(c[1]), cut, d["conf"], (y2 - y1)))

summary = []
for tid, pts in tracks.items():
    a = np.array([(t, x, y) for t, x, y, *_ in pts])
    inside = np.mean((a[:, 1] > -0.5) & (a[:, 1] < 10.5) & (a[:, 2] > -0.5) & (a[:, 2] < 20.5))
    summary.append((tid, len(pts), a[0, 0], a[-1, 0], np.median(a[:, 1]), np.median(a[:, 2]), inside))
summary.sort(key=lambda s: -s[1])
print("id  n  t0  t1  med_x  med_y  frac_inside_court")
for s in summary:
    print(f"{s[0]:3d} {s[1]:4d} {s[2]:6.2f} {s[3]:6.2f} {s[4]:6.2f} {s[5]:6.2f} {s[6]:.2f}")
json.dump({str(k): v for k, v in tracks.items()}, open(out + "_court.json", "w"))

# plot: court-y (depth) vs time for main tracks, and top-down map
main = [s[0] for s in summary if s[1] > 30 and s[6] > 0.6]
cols = [(0, 0, 255), (0, 200, 0), (255, 0, 0), (0, 200, 255), (255, 0, 255), (255, 255, 0)]
P = np.full((420, 900, 3), 255, np.uint8)
T = max(fr["t"] for fr in dets["frames"])
for yy in [0, 3.05, 10, 16.95, 20]:
    py = int(10 + yy * 20)
    cv2.line(P, (40, py), (890, py), (200, 200, 200), 1)
    cv2.putText(P, f"{yy}", (2, py + 4), 0, 0.35, (0, 0, 0), 1)
for t in range(0, int(T) + 1, 2):
    px = int(40 + t / T * 850)
    cv2.line(P, (px, 10), (px, 410), (235, 235, 235), 1)
    cv2.putText(P, str(t), (px - 4, 418), 0, 0.3, (0, 0, 0), 1)
for i, tid in enumerate(main):
    for t, x, y, cut, *_ in tracks[tid]:
        px, py = int(40 + t / T * 850), int(10 + min(max(y, 0), 20) * 20)
        cv2.circle(P, (px, py), 1 if not cut else 3, cols[i % len(cols)], -1)
    cv2.putText(P, f"id{tid}", (800, 30 + 14 * i), 0, 0.4, cols[i % len(cols)], 1)
cv2.imwrite(out + "_depth_time.png", P)
# lateral
P2 = np.full((240, 900, 3), 255, np.uint8)
for xx in [0, 5, 10]:
    py = int(10 + xx * 20)
    cv2.line(P2, (40, py), (890, py), (200, 200, 200), 1)
    cv2.putText(P2, f"{xx}", (2, py + 4), 0, 0.35, (0, 0, 0), 1)
for i, tid in enumerate(main):
    for t, x, y, cut, *_ in tracks[tid]:
        cv2.circle(P2, (int(40 + t / T * 850), int(10 + min(max(x, 0), 10) * 20)), 1, cols[i % len(cols)], -1)
cv2.imwrite(out + "_lateral_time.png", P2)
print("main tracks:", main)
