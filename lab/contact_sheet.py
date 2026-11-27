"""Build timestamped contact sheets from a video for manual review.

Usage: python lab/contact_sheet.py VIDEO OUT_PREFIX [--start S] [--end E] [--step S] [--cols N] [--width W]
"""
import argparse
import cv2
import numpy as np

ap = argparse.ArgumentParser()
ap.add_argument("video")
ap.add_argument("out")
ap.add_argument("--start", type=float, default=0)
ap.add_argument("--end", type=float, default=1e9)
ap.add_argument("--step", type=float, default=1.0)
ap.add_argument("--cols", type=int, default=4)
ap.add_argument("--rows", type=int, default=4)
ap.add_argument("--width", type=int, default=455)
ap.add_argument("--grid", action="store_true", help="overlay a 10%% grid")
a = ap.parse_args()

cap = cv2.VideoCapture(a.video)
fps = cap.get(cv2.CAP_PROP_FPS)
n = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
dur = n / fps
times = []
t = a.start
while t < min(a.end, dur):
    times.append(t)
    t += a.step
tiles = []
for t in times:
    idx = int(round(t * fps))
    cap.set(cv2.CAP_PROP_POS_FRAMES, idx)
    ok, f = cap.read()
    if not ok:
        continue
    h, w = f.shape[:2]
    if a.grid:
        for k in range(1, 10):
            cv2.line(f, (w * k // 10, 0), (w * k // 10, h), (255, 255, 0), 1)
            cv2.line(f, (0, h * k // 10), (w, h * k // 10), (255, 255, 0), 1)
    s = a.width / w
    f = cv2.resize(f, (a.width, int(h * s)))
    cv2.rectangle(f, (0, 0), (150, 24), (0, 0, 0), -1)
    cv2.putText(f, f"{t:6.2f}s f{idx}", (4, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (0, 255, 255), 1)
    tiles.append(f)
per = a.cols * a.rows
for p in range(0, len(tiles), per):
    chunk = tiles[p:p + per]
    while len(chunk) % a.cols:
        chunk.append(np.zeros_like(chunk[0]))
    rows = [np.hstack(chunk[i:i + a.cols]) for i in range(0, len(chunk), a.cols)]
    cv2.imwrite(f"{a.out}_{p // per + 1}.jpg", np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 85])
print(len(tiles), "tiles", fps, n)
