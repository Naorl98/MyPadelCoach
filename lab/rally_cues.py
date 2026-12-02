"""Which cues separate play from not-play? Evaluated on clips with hand-annotated play intervals.

For every half second of a clip, a few cues are computed from the pipeline output (analysis_input.json):
  near / far   fastest court speed (m/s) of an on-court player on that side of the net
  both         the slower of the two sides' fastest players (play needs BOTH sides to move)
  total        sum of all on-court players' speeds
  onsets       audio impacts within +-1.5 s
  both_x_on    `both` where an impact is within 1.5 s, else 0

Each cue is scored by AUC (probability that a random play half-second scores higher than a random
not-play half-second; 0.5 = useless, 1.0 = perfect). The combined rule is then tested the honest way:
its threshold is chosen on one clip and applied to the other.

The annotations are in ANNOTATIONS below and come from watching the footage (docs/results.md).
No footage, frame or audio leaves the machine: the script reads only the numeric pipeline output.

Usage: python lab/rally_cues.py media-service/work
"""
import json
import os
import sys

import numpy as np

ANNOTATIONS = {
    # workdir name: (description, [play intervals in seconds])
    "red": ("red court, 8184336: tail of a rally, 18 s pause, one served point", [(0.0, 1.4), (19.2, 24.3)]),
    "blue_reg": ("blue court, 8088277: ball collection, then one short exchange", [(19.4, 23.0)]),
    "rally": ("blue court, 8088267 (rebuilt from a sliding crop): rally, ball picked up, second rally, play over", [(0.0, 13.0), (17.7, 23.0)]),
}
STEP = 0.5


def speeds(track):
    pts = [(r[0], r[6], r[7]) for r in track["frames"] if (r[8] & 4) and r[6] is not None and -0.5 <= r[6] <= 10.5 and -0.5 <= r[7] <= 20.5]
    out, j = [], 0
    for i, (t, x, y) in enumerate(pts):
        while j < i and t - pts[j][0] > 1.0:
            j += 1
        t0, x0, y0 = pts[j]
        if 0.4 <= t - t0 <= 1.2:
            out.append((t, float(np.hypot(x - x0, y - y0)) / (t - t0), y))
    return out


def features(d):
    dur = d["video"]["duration"]
    ts = np.arange(0, dur, STEP)
    sp = [speeds(tr) for tr in d["tracks"]]
    on = np.array([o["t"] for o in d["audio"]["onsets"]])
    rows = []
    for t in ts:
        near = far = total = 0.0
        for s in sp:
            v = [(x[1], x[2]) for x in s if abs(x[0] - (t + STEP / 2)) <= 0.5]
            if not v:
                continue
            m = max(a for a, _ in v)
            total += m
            if np.median([y for _, y in v]) >= 10:
                near = max(near, m)
            else:
                far = max(far, m)
        k = int((np.abs(on - (t + STEP / 2)) <= 1.5).sum()) if len(on) else 0
        both = min(near, far)
        rows.append({"t": t, "near": near, "far": far, "both": both, "total": total, "onsets": k, "both_x_on": both if k else 0.0})
    return rows


def auc(pos, neg):
    if not len(pos) or not len(neg):
        return float("nan")
    pos, neg = np.asarray(pos), np.asarray(neg)
    return float(((pos[:, None] > neg[None, :]).sum() + 0.5 * (pos[:, None] == neg[None, :]).sum()) / (len(pos) * len(neg)))


def label(rows, play):
    return np.array([any(a <= r["t"] + STEP / 2 <= b for a, b in play) for r in rows])


def pr(score, y, thr):
    pred = score >= thr
    tp = int((pred & y).sum())
    return tp / max(1, int(pred.sum())), tp / max(1, int(y.sum())), int(pred.sum())


def main(root):
    data = {}
    for name, (desc, play) in ANNOTATIONS.items():
        p = os.path.join(root, name, "analysis_input.json")
        if not os.path.exists(p):
            print(f"skip {name}: {p} missing")
            continue
        rows = features(json.load(open(p)))
        data[name] = (rows, label(rows, play))
        y = data[name][1]
        print(f"\n{name}: {desc}\n  {int(y.sum()) * STEP:.1f} s play, {int((~y).sum()) * STEP:.1f} s not play")
        for k in ("near", "far", "both", "total", "onsets", "both_x_on"):
            v = np.array([r[k] for r in rows])
            print(f"  {k:10s} AUC {auc(v[y], v[~y]):.2f}   play median {np.median(v[y]):.2f}   not-play median {np.median(v[~y]):.2f}   not-play max {v[~y].max():.2f}")
    names = list(data)
    if len(names) < 2:
        return
    print("\nthreshold chosen on one clip, tested on the other (cue: both_x_on, best F1 on the training clip)")
    for a, b in ((names[0], names[1]), (names[1], names[0])):
        ra, ya = data[a]
        rb, yb = data[b]
        va, vb = np.array([r["both_x_on"] for r in ra]), np.array([r["both_x_on"] for r in rb])
        best = max(np.unique(va[va > 0]), key=lambda th: (lambda p, r, _: 2 * p * r / max(p + r, 1e-9))(*pr(va, ya, th)))
        p, r, n = pr(vb, yb, best)
        print(f"  train {a} -> threshold {best:.2f} m/s; test {b}: precision {p:.2f}, recall {r:.2f}, {n * STEP:.1f} s flagged as play of {len(rb) * STEP:.1f} s")


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "media-service/work")
