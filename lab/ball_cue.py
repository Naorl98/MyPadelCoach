"""Is "something small and fast is flying over the court" a usable cue for play?

Not ball tracking: no position is kept. For every frame of a processed clip this counts small blobs that
moved between consecutive frames (three-frame difference), lie over the calibrated court (or just above it
in the picture, where an airborne ball appears), are outside every tracked person's box, and have a partner
blob in the next frame at a plausible flight distance. The per-half-second rate is then scored against the
hand-annotated play intervals of lab/rally_cues.py (AUC), per clip, and one threshold is tested across clips.

Reads only a work directory of run_local.py; nothing leaves the machine. Writes WORKDIR/ball_cue.json.

Usage: python lab/ball_cue.py media-service/work
"""
import json
import os
import sys

import cv2
import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "media-service"))
sys.path.insert(0, os.path.dirname(__file__))
from padelcv.ballcue import flight_rate  # noqa: E402
from rally_cues import ANNOTATIONS, auc  # noqa: E402

STEP = 0.5
root = sys.argv[1]
series = {}
for name, (desc, play) in ANNOTATIONS.items():
    wd = os.path.join(root, name)
    if not os.path.exists(os.path.join(wd, "analysis_input.json")):
        continue
    r = flight_rate(wd, step=STEP)
    json.dump(r, open(os.path.join(wd, "ball_cue.json"), "w"))
    t = np.array(r["t"])
    v = np.array(r["rate"])
    lab = np.array([any(a <= x < b for a, b in play) for x in t])
    series[name] = (t, v, lab)
    print(f"\n{name}: {desc}")
    print(f"  AUC {auc(v[lab], v[~lab]):.2f}   play median {np.median(v[lab]):.2f}   not-play median {np.median(v[~lab]):.2f}   not-play p90 {np.percentile(v[~lab], 90):.2f}")
    print("  per second:", " ".join(f"{int(a)}:{b:.0f}{'*' if c else ''}" for a, b, c in zip(t[::2], (v[::2] + np.r_[v[1::2], 0][:len(v[::2])]), lab[::2])))
