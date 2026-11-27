"""Run the ingest pipeline on a local file (development / evaluation).

Usage: python run_local.py VIDEO WORKDIR [--kind clip|match] [--hz 10]
"""
import argparse
import json
import time

from padelcv.pipeline import Ingest, IngestOptions

ap = argparse.ArgumentParser()
ap.add_argument("video")
ap.add_argument("workdir")
ap.add_argument("--kind", default="clip")
ap.add_argument("--hz", type=float, default=None)
a = ap.parse_args()
t0 = time.time()
last = [0.0]


def prog(stage, frac):
    if frac - last[0] >= 0.05 or frac >= 0.999:
        last[0] = frac
        print(f"[{time.time() - t0:6.1f}s] {stage:10s} {frac * 100:5.1f}%", flush=True)


res = Ingest(a.workdir, a.video, IngestOptions(kind=a.kind, track_hz=a.hz), prog).run()
print(json.dumps(res, indent=1))
print(f"total {time.time() - t0:.1f}s")
