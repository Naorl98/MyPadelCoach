"""Profile the tracking stage on an already-normalised clip: where does the time go?

  python lab/profile_track.py WORKDIR [--frames 40] [--threads 1,2,4,6,8,11]

WORKDIR is a pipeline work directory (needs playback.mp4 and the *.done.json checkpoints).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "media-service"))
from padelcv.detect import PersonDetector  # noqa: E402
from padelcv.media import iter_frames  # noqa: E402
from padelcv.pipeline import Ingest, IngestOptions  # noqa: E402
from padelcv.track import Tracker, appearance  # noqa: E402

ap = argparse.ArgumentParser()
ap.add_argument("workdir")
ap.add_argument("--frames", type=int, default=40)
ap.add_argument("--threads", default="")
a = ap.parse_args()

ing = Ingest(a.workdir, os.path.join(a.workdir, "source"), IngestOptions(kind="clip"))
pb = json.load(open(os.path.join(a.workdir, "normalize.done.json")))
pb = pb.get("playback", pb)
w, h = pb["width"], pb["height"]
roi = ing._far_roi(w, h)
print(f"frame {w}x{h}, far ROI {roi}, logical CPUs {os.cpu_count()}")

t0 = time.perf_counter()
frames = []
for i, (t, f) in enumerate(iter_frames(os.path.join(a.workdir, "playback.mp4"), w, h, fps=10)):
    frames.append((t, f.copy()))
    if len(frames) >= a.frames:
        break
decode = (time.perf_counter() - t0) / len(frames)

det = PersonDetector()
T = {"infer": 0.0, "pre_post": 0.0}
orig = det.sess.run


def timed(*args, **kw):
    s = time.perf_counter()
    r = orig(*args, **kw)
    T["infer"] += time.perf_counter() - s
    return r


class Wrap:
    def run(self, *args, **kw):
        return timed(*args, **kw)


det.sess = Wrap()
trk = Tracker()
t_det = t_trk = t_app = 0.0
n_inf = 0
det.detect(frames[0][1], far_roi=roi)  # warm-up
T["infer"] = 0.0
for t, f in frames:
    s = time.perf_counter()
    dets = det.detect(f, far_band=0.4, far_roi=roi)
    t_det += time.perf_counter() - s
    n_inf += 2 if roi else 1
    s = time.perf_counter()
    out = trk.update(dets, f, t)
    t_trk += time.perf_counter() - s
    s = time.perf_counter()
    for _, d in out:
        appearance(f, [d.x1, d.y1, d.x2, d.y2])
    t_app += time.perf_counter() - s
n = len(frames)
rows = [("decode (ffmpeg pipe)", decode), ("detector: ONNX inference", T["infer"] / n), ("detector: resize/decode/NMS", (t_det - T["infer"]) / n),
        ("tracker association", t_trk / n), ("appearance histograms", t_app / n)]
total = sum(v for _, v in rows)
print(f"\nper sampled frame ({n} frames, {n_inf / n:.0f} inferences per frame, {T['infer'] / n_inf * 1000:.0f} ms per inference):")
for k, v in rows:
    print(f"  {k:30s} {v * 1000:8.1f} ms  {v / total * 100:5.1f} %")
print(f"  {'total':30s} {total * 1000:8.1f} ms  -> {total * 10:.1f}x real time at 10 Hz")

if a.threads:
    blob = np.zeros((1, 3, det.size, det.size), np.float32)
    f = frames[0][1]
    print("\nthread sweep (ms per inference, median of 8):")
    for th in [int(x) for x in a.threads.split(",")]:
        d = PersonDetector(threads=th)
        d._run(f)
        ts = []
        for _ in range(8):
            s = time.perf_counter()
            d._run(f)
            ts.append(time.perf_counter() - s)
        print(f"  {th:2d} threads: {np.median(ts) * 1000:6.0f}")
