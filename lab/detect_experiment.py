"""Compare person detectors/trackers on a clip; dump per-frame tracks to JSON and an overlay sheet.

Usage: python lab/detect_experiment.py VIDEO OUT_PREFIX --model yolo11n.pt [--imgsz 1280] [--tracker bytetrack.yaml]
"""
import argparse
import json
import time
import cv2
import numpy as np
from ultralytics import YOLO

ap = argparse.ArgumentParser()
ap.add_argument("video")
ap.add_argument("out")
ap.add_argument("--model", default="yolo11n.pt")
ap.add_argument("--imgsz", type=int, default=1280)
ap.add_argument("--tracker", default="bytetrack.yaml")
ap.add_argument("--conf", type=float, default=0.15)
ap.add_argument("--stride", type=int, default=1)
a = ap.parse_args()

model = YOLO(a.model)
cap = cv2.VideoCapture(a.video)
fps = cap.get(cv2.CAP_PROP_FPS)
frames = []
i = 0
t0 = time.time()
overlay = {}
while True:
    ok, f = cap.read()
    if not ok:
        break
    if i % a.stride == 0:
        r = model.track(f, persist=True, classes=[0], imgsz=a.imgsz, conf=a.conf, tracker=a.tracker, verbose=False)[0]
        dets = []
        if r.boxes is not None and len(r.boxes):
            ids = r.boxes.id.cpu().numpy().astype(int) if r.boxes.id is not None else [-1] * len(r.boxes)
            for b, c, tid in zip(r.boxes.xyxy.cpu().numpy(), r.boxes.conf.cpu().numpy(), ids):
                dets.append({"id": int(tid), "box": [round(float(x), 1) for x in b], "conf": round(float(c), 3)})
        frames.append({"f": i, "t": round(i / fps, 4), "dets": dets})
        if i % 60 == 0:
            g = f.copy()
            for d in dets:
                x1, y1, x2, y2 = map(int, d["box"])
                cv2.rectangle(g, (x1, y1), (x2, y2), (0, 255, 0), 1)
                cv2.putText(g, f"{d['id']}:{d['conf']:.2f}", (x1, y1 - 2), 0, 0.4, (0, 255, 255), 1)
            overlay[i] = g
    i += 1
el = time.time() - t0
json.dump({"fps": fps, "model": a.model, "imgsz": a.imgsz, "frames": frames}, open(a.out + ".json", "w"))
ks = sorted(overlay)
tiles = [cv2.resize(overlay[k], (455, 256)) for k in ks]
while len(tiles) % 4:
    tiles.append(np.zeros_like(tiles[0]))
cv2.imwrite(a.out + "_overlay.jpg", np.vstack([np.hstack(tiles[j:j + 4]) for j in range(0, len(tiles), 4)]))
ids = {}
for fr in frames:
    for d in fr["dets"]:
        ids.setdefault(d["id"], []).append(fr["t"])
print(f"{a.model} imgsz={a.imgsz}: {len(frames)} frames in {el:.1f}s ({len(frames) / el:.1f} fps)")
print("dets/frame:", np.mean([len(fr['dets']) for fr in frames]).round(2))
for k, v in sorted(ids.items(), key=lambda kv: -len(kv[1])):
    print(f"  id {k}: {len(v)} frames  {v[0]:.2f}-{v[-1]:.2f}s")
