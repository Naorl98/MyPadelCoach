"""Automatic play proposals against hand-annotated play, per clip.

Runs padelcv.segment.propose_points on the stored pipeline output of each annotated clip (ANNOTATIONS in
lab/rally_cues.py) and prints the proposed intervals, how each annotated rally was covered, and how much
annotated pause was proposed as play. Also repeats the proposal with the two relative thresholds varied, to
show how much the result depends on them.

The thresholds were chosen on these same clips. This script is therefore a regression check, not a
validation: it cannot show that the rule works on a clip it has not seen.

Reads numeric pipeline output only. Usage: python lab/segment_check.py media-service/work
"""
import json
import os
import sys

import numpy as np

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "media-service"))
sys.path.insert(0, os.path.dirname(__file__))
from padelcv import segment  # noqa: E402
from rally_cues import ANNOTATIONS  # noqa: E402


def overlap(a, b):
    return max(0.0, min(a[1], b[1]) - max(a[0], b[0]))


def report(name, play, pts, dur):
    iv = [(p["start"], p["end"]) for p in pts]
    print(f"  proposed: {', '.join(f'{a:.2f}-{b:.2f}' for a, b in iv) or 'nothing'}")
    for r in play:
        hits = [x for x in iv if overlap(r, x) > 0]
        if len(hits) == 1 and sum(1 for q in play if overlap(q, hits[0]) > 0) == 1:
            print(f"    rally {r[0]:.1f}-{r[1]:.1f}: one proposal, start {hits[0][0] - r[0]:+.2f} s, end {hits[0][1] - r[1]:+.2f} s")
        else:
            print(f"    rally {r[0]:.1f}-{r[1]:.1f}: {'missed' if not hits else 'not separated from its neighbours'}")
    pause = dur - sum(b - a for a, b in play)
    false = sum(b - a for a, b in iv) - sum(overlap(r, x) for r in play for x in iv)
    print(f"    annotated pause proposed as play: {false:.1f} s of {pause:.1f} s; proposals that touch no rally: {sum(1 for x in iv if not any(overlap(r, x) > 0 for r in play))}")
    return len(iv) == len(play) and all(sum(1 for x in iv if overlap(r, x) > 0) == 1 for r in play)


def main(root):
    data = {}
    for name, (desc, play) in ANNOTATIONS.items():
        f = os.path.join(root, name, "analysis_input.json")
        if os.path.exists(f):
            d = json.load(open(f))
            data[name] = (desc, play, d["audio"]["onsets"], d["video"]["duration"])
    for name, (desc, play, onsets, dur) in data.items():
        print(f"\n{name}: {desc}")
        report(name, play, segment.propose_points(onsets, np.zeros(1), dur), dur)
    print("\nsensitivity: clips (of %d) where every annotated rally gets exactly one proposal and nothing else is proposed" % len(data))
    seed0, keep0, win0 = segment.LOUD_SEED, segment.LOUD_KEEP, segment.LOUD_WINDOW
    for win in (1.0, 1.5, 2.0):
        row = []
        for seed, keep in ((0.4, 0.3), (0.5, 0.2), (0.5, 0.3), (0.5, 0.4), (0.6, 0.3)):
            segment.LOUD_SEED, segment.LOUD_KEEP, segment.LOUD_WINDOW = seed, keep, win
            ok = 0
            for name, (desc, play, onsets, dur) in data.items():
                iv = [(p["start"], p["end"]) for p in segment.propose_points(onsets, np.zeros(1), dur)]
                ok += len(iv) == len(play) and all(sum(1 for x in iv if overlap(r, x) > 0) == 1 for r in play)
            row.append(f"seed {seed} keep {keep}: {ok}")
        print(f"  window {win} s   " + "   ".join(row))
    segment.LOUD_SEED, segment.LOUD_KEEP, segment.LOUD_WINDOW = seed0, keep0, win0


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "media-service/work")
