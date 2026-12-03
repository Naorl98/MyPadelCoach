"""Exchange detection against hand annotations: the proposer in use before (loudness of relative onset
strength) and padelcv.exchanges, on the same stored pipeline output. Reads numbers and the clip's own audio
from the work directory; nothing leaves the machine.

The thresholds of both were chosen on these clips. This is a development-set comparison, not a validation.

Usage: python lab/exchange_eval.py media-service/work
"""
import json
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "media-service"))
from padelcv import exchanges as ex, segment  # noqa: E402
from padelcv.media import read_audio  # noqa: E402
from padelcv.membership import classify  # noqa: E402

# play intervals from watching the footage, with the uncertainty of each boundary in seconds (docs/results.md)
ANNOTATIONS = {
    "red": ("red court 8184336: tail of a rally, pause, one served point", [(0.0, 1.4, 0.5), (19.2, 24.3, 1.0)]),
    "blue_reg": ("blue court 8088277: ball collection, one short exchange", [(19.4, 23.0, 0.5)]),
    "rally": ("blue court 8088267, vertical export: rally, ball picked up, second rally", [(0.0, 13.0, 0.5), (17.7, 23.0, 0.5)]),
}


def ov(a, b):
    return max(0.0, min(a[1], b[1]) - max(a[0], b[0]))


def score(play, iv, dur):
    truth = [(a, b) for a, b, _ in play]
    matched = [x for x in iv if any(ov(x, r) > 0 for r in truth)]
    found = [r for r in truth if any(ov(x, r) > 0 for x in iv)]
    merges = sum(1 for x in iv if sum(1 for r in truth if ov(x, r) > 0) > 1)
    splits = sum(1 for r in truth if sum(1 for x in iv if ov(x, r) > 0) > 1)
    errs = []
    for r in truth:
        hit = [x for x in iv if ov(x, r) > 0]
        if len(hit) == 1:
            errs += [abs(hit[0][0] - r[0]), abs(hit[0][1] - r[1])]
    false_s = sum(b - a for a, b in iv) - sum(ov(x, r) for x in iv for r in truth)
    pause_s = dur - sum(b - a for a, b in truth)
    cover = sum(ov(x, r) for x in iv for r in truth) / max(1e-6, sum(b - a for a, b in truth))
    return {"proposed": len(iv), "precision": len(matched) / len(iv) if iv else None, "recall": len(found) / len(truth),
            "merges": merges, "splits": splits, "max_boundary_err": round(max(errs), 2) if errs else None,
            "false_play_s": round(false_s, 1), "pause_s": round(pause_s, 1), "play_coverage": round(cover, 2)}


def main(root):
    for name, (desc, play) in ANNOTATIONS.items():
        p = os.path.join(root, name)
        a = json.load(open(os.path.join(p, "analysis_input.json")))
        dur = a["video"]["duration"]
        old = segment.loud_intervals(a["audio"]["onsets"], dur) or [(q["start"], q["end"]) for q in segment._rhythm_points(a["audio"]["onsets"], [], dur)]
        onsets = ex.hit_levels(read_audio(os.path.join(p, "playback.mp4")), [{"t": o["t"], "strength": o["strength"]} for o in a["audio"]["onsets"]])
        members = [t for t in a["tracks"] if classify(t, a["video"]["height"])["member"]]
        res = ex.find_exchanges(onsets, dur, members)
        sup = [(x["start"], x["end"]) for x in res["exchanges"] if x["state"] == "play"]
        unc = [(x["start"], x["end"]) for x in res["exchanges"] if x["state"] != "play"]
        print(f"\n{name}: {desc} ({dur:.1f} s)")
        print("  annotated :", ", ".join(f"{a:.1f}-{b:.1f} (+-{u})" for a, b, u in play))
        print("  before    :", ", ".join(f"{a:.2f}-{b:.2f}" for a, b in old), score(play, old, dur))
        print("  supported :", ", ".join(f"{a:.2f}-{b:.2f}" for a, b in sup) or "none", score(play, sup, dur))
        print("  uncertain :", ", ".join(f"{a:.2f}-{b:.2f}" for a, b in unc) or "none")
        print("  featured  :", res["featured"])
        print("  timeline  :", " | ".join(f"{s['start']:.1f}-{s['end']:.1f} {s['state']}" for s in res["timeline"]))


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "media-service/work")
