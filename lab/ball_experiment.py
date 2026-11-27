"""Active-ball candidate detection experiment.

Candidates = small blobs that are (a) yellow-green/bright, and (b) moving (absent from a temporal median
background). Static spare balls are suppressed by the background. Candidates are then linked into short
tracks with a constant-velocity gate; isolated candidates are discarded as noise.

Usage: python lab/ball_experiment.py VIDEO OUT_PREFIX [--start S --end E]
"""
import argparse
import json
import cv2
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("video")
ap.add_argument("out")
ap.add_argument("--start", type=float, default=0)
ap.add_argument("--end", type=float, default=1e9)
a = ap.parse_args()

cap = cv2.VideoCapture(a.video)
fps = cap.get(cv2.CAP_PROP_FPS)
frames = []
while True:
    ok, f = cap.read()
    if not ok:
        break
    frames.append(f)
N = len(frames)
cands = []
K = 7
for i in range(N):
    t = i / fps
    if t < a.start or t > a.end:
        continue
    lo, hi = max(0, i - K), min(N, i + K + 1)
    nb = [frames[j] for j in range(lo, hi, 2) if abs(j - i) >= 2]
    med = np.median(np.stack(nb), 0).astype(np.uint8)
    f = frames[i]
    diff = cv2.absdiff(f, med).max(2)
    hsv = cv2.cvtColor(f, cv2.COLOR_BGR2HSV)
    yellow = cv2.inRange(hsv, (26, 110, 150), (42, 255, 255))
    m = ((diff > 35) & (yellow > 0)).astype(np.uint8)
    m = cv2.dilate(m, np.ones((2, 2), np.uint8))
    n, lab, st, cen = cv2.connectedComponentsWithStats(m)
    for k in range(1, n):
        area = st[k, cv2.CC_STAT_AREA]
        if 2 <= area <= 40:
            w_, h_ = st[k, cv2.CC_STAT_WIDTH], st[k, cv2.CC_STAT_HEIGHT]
            if max(w_, h_) <= 18:
                cands.append({"f": i, "t": round(t, 3), "x": float(cen[k][0]), "y": float(cen[k][1]), "a": int(area)})

# link into tracks
by_f = {}
for c in cands:
    by_f.setdefault(c["f"], []).append(c)
tracks = []
active = []
for i in sorted(by_f):
    used = set()
    new_active = []
    for tr in active:
        last = tr[-1]
        gap = i - last["f"]
        if gap > 4:
            tracks.append(tr)
            continue
        if len(tr) >= 2:
            p = tr[-2]
            vx = (last["x"] - p["x"]) / max(1, last["f"] - p["f"])
            vy = (last["y"] - p["y"]) / max(1, last["f"] - p["f"])
        else:
            vx = vy = 0
        px, py = last["x"] + vx * gap, last["y"] + vy * gap
        best, bd = None, 25 + 10 * gap
        for j, c in enumerate(by_f[i]):
            if j in used:
                continue
            d = np.hypot(c["x"] - px, c["y"] - py)
            if d < bd:
                best, bd = j, d
        if best is not None:
            used.add(best)
            tr.append(by_f[i][best])
        new_active.append(tr)
    for j, c in enumerate(by_f[i]):
        if j not in used:
            new_active.append([c])
    active = new_active
tracks += active


def smooth_ok(tr):
    """Ball flight in image space is close to a low-order curve; clutter is not."""
    if len(tr) < 8:
        return False
    f = np.array([c["f"] for c in tr], float)
    x = np.array([c["x"] for c in tr]); y = np.array([c["y"] for c in tr])
    if np.hypot(x[-1] - x[0], y[-1] - y[0]) < 25:
        return False
    rx = x - np.polyval(np.polyfit(f, x, 2), f); ry = y - np.polyval(np.polyfit(f, y, 2), f)
    return float(np.sqrt(np.mean(rx ** 2 + ry ** 2))) < 2.5


good = [tr for tr in tracks if smooth_ok(tr)]
cov = np.zeros(N, bool)
for tr in good:
    for c in tr:
        cov[c["f"]] = True
print(f"candidates={len(cands)}  tracks>=5={len(good)}  frames with linked ball={cov.sum()}/{N} ({cov.mean() * 100:.1f}%)")
for tr in good:
    print(f"  {tr[0]['t']:6.2f}-{tr[-1]['t']:6.2f}s  n={len(tr):3d}  ({tr[0]['x']:.0f},{tr[0]['y']:.0f})->({tr[-1]['x']:.0f},{tr[-1]['y']:.0f})")
json.dump({"fps": fps, "tracks": good}, open(a.out + ".json", "w"))
# overlay a sheet of the longest tracks
vis = []
for tr in sorted(good, key=len, reverse=True)[:8]:
    f = frames[tr[len(tr) // 2]["f"]].copy()
    pts = np.array([(c["x"], c["y"]) for c in tr], np.int32)
    cv2.polylines(f, [pts], False, (0, 0, 255), 1)
    cv2.putText(f, f"{tr[0]['t']:.2f}-{tr[-1]['t']:.2f}s", (5, 20), 0, 0.6, (0, 255, 255), 2)
    vis.append(cv2.resize(f, (455, 256)))
while vis and len(vis) % 4:
    vis.append(np.zeros_like(vis[0]))
if vis:
    cv2.imwrite(a.out + "_tracks.jpg", np.vstack([np.hstack(vis[j:j + 4]) for j in range(0, len(vis), 4)]))
