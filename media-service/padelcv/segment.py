"""Point (rally) boundary proposals.

Signals:
  * audio impact onsets (rally rhythm ~0.7-2 s between shots), and
  * player motion energy from tracks (players move fast during rallies, walk slowly between points).
A rally is a run of onsets with gaps < MAX_SHOT_GAP that overlaps elevated motion. Boundaries are
proposals for the user to confirm or edit; they are never treated as ground truth.
"""
from __future__ import annotations

import numpy as np

MAX_SHOT_GAP = 3.5  # s; longer silences end a rally (lobs + glass rarely exceed this)
PRE_ROLL = 1.5  # s before the first impact (serve preparation)
POST_ROLL = 2.0  # s after the last impact (ball dies / reaction)
MIN_IMPACTS = 3


def motion_energy(tracks: dict[str, list[dict]], duration: float, hz: float = 10.0) -> np.ndarray:
    """Mean image-space speed (body heights / s) of all tracked people, sampled at hz."""
    n = int(duration * hz) + 1
    acc, cnt = np.zeros(n), np.zeros(n)
    for pts in tracks.values():
        for a, b in zip(pts, pts[1:]):
            dt = b["t"] - a["t"]
            if dt <= 0 or dt > 0.5:
                continue
            ha = max(a["box"][3] - a["box"][1], 8)
            fa = np.array([(a["box"][0] + a["box"][2]) / 2, a["box"][3]])
            fb = np.array([(b["box"][0] + b["box"][2]) / 2, b["box"][3]])
            v = np.linalg.norm(fb - fa) / ha / dt
            i = int(b["t"] * hz)
            if i < n:
                acc[i] += min(v, 5)
                cnt[i] += 1
    e = np.where(cnt > 0, acc / np.maximum(cnt, 1), 0)
    k = int(hz)  # 1 s smoothing
    return np.convolve(e, np.ones(k) / k, mode="same")


# ---------------------------------------------------------------------------------------------
# Loudness: where on the timeline are the hits of THIS court?
#
# Impact sounds never stop on a padel club recording: neighbouring courts, a ball bounced on the
# racket, balls hit back between points. Counting impacts therefore proposed one interval for a
# whole clip. On the three annotated clips the hits of a rally on the filmed court are louder than
# that background, and it is the only cue that points the same way on all three (lab/rally_cues.py:
# player speed does not; lab/ball_cue.py: small fast blobs do not).
#
# The curve L(t) sums how far each impact within +-LOUD_WINDOW s rises above the detection floor.
# An interval is proposed where L exceeds LOUD_SEED of its peak, and is extended while L stays above
# LOUD_KEEP of the peak. The thresholds are relative because recording level differs between
# cameras. They were chosen on those same three clips, so the result is a proposal with low
# confidence: boundaries were 0.5-3.6 s off there, and a person confirms, adjusts or discards it.
# ---------------------------------------------------------------------------------------------
LOUD_WINDOW = 1.5  # s
LOUD_FLOOR = 2.0  # onset strength below which an impact adds nothing
LOUD_SEED = 0.5
LOUD_KEEP = 0.3
LOUD_STEP = 0.25  # s
LOUD_MIN_S = 1.5  # shortest interval worth proposing
LOUD_MERGE_S = 1.0


def loudness(onsets: list[dict], duration: float) -> tuple[np.ndarray, np.ndarray]:
    """(times, L): L[i] describes the step starting at times[i]."""
    ts = np.arange(0.0, max(duration, LOUD_STEP), LOUD_STEP)
    mid = ts + LOUD_STEP / 2
    out = np.zeros(len(ts))
    for o in onsets:
        w = max(0.0, float(o.get("strength", 0.0)) - LOUD_FLOOR)
        if w > 0:
            out[np.abs(mid - o["t"]) <= LOUD_WINDOW] += w
    return ts, out


def loud_intervals(onsets: list[dict], duration: float) -> list[tuple[float, float]]:
    ts, L = loudness(onsets, duration)
    if not len(L) or L.max() <= 0:
        return []
    # a long recording can contain one freak noise; a clip is judged against its own loudest moment
    ref = float(L.max()) if duration <= 180 else float(np.percentile(L[L > 0], 98))
    keep, seed = L >= LOUD_KEEP * ref, L >= LOUD_SEED * ref
    runs: list[list[float]] = []
    i = 0
    while i < len(L):
        if not keep[i]:
            i += 1
            continue
        j = i
        while j + 1 < len(L) and keep[j + 1]:
            j += 1
        if seed[i:j + 1].any():
            runs.append([float(ts[i]), float(min(duration, ts[j] + LOUD_STEP))])
        i = j + 1
    merged: list[list[float]] = []
    for r in runs:
        if merged and r[0] - merged[-1][1] < LOUD_MERGE_S:
            merged[-1][1] = r[1]
        else:
            merged.append(r)
    return [(a, b) for a, b in merged if b - a >= LOUD_MIN_S]


def propose_points(onsets: list[dict], energy: np.ndarray, duration: float, hz: float = 10.0) -> list[dict]:
    """Candidate play intervals. Loudness first; the impact-rhythm rule below when loudness says nothing."""
    loud = loud_intervals(onsets, duration)
    if loud:
        out = []
        for a, b in loud:
            n = sum(1 for o in onsets if a <= o["t"] <= b)
            out.append({"start": round(a, 2), "end": round(b, 2), "impacts": n, "confidence": "low", "source": "auto",
                        "method": "loudness"})
        return out
    return _rhythm_points(onsets, energy, duration, hz)


def _rhythm_points(onsets: list[dict], energy: np.ndarray, duration: float, hz: float = 10.0) -> list[dict]:
    ts = [o["t"] for o in onsets]
    clusters: list[list[float]] = []
    for t in ts:
        if clusters and t - clusters[-1][-1] <= MAX_SHOT_GAP:
            clusters[-1].append(t)
        else:
            clusters.append([t])
    active_thr = float(np.percentile(energy, 60)) if len(energy) else 0.0
    points = []
    for c in clusters:
        if len(c) < MIN_IMPACTS:
            continue
        s, e = max(0.0, c[0] - PRE_ROLL), min(duration, c[-1] + POST_ROLL)
        seg = energy[int(s * hz):int(e * hz) + 1]
        motion = float(seg.mean()) if len(seg) else 0.0
        conf = "high" if len(c) >= 5 and motion >= active_thr else "medium" if len(c) >= 4 else "low"
        points.append({"start": round(s, 2), "end": round(e, 2), "impacts": len(c), "confidence": conf,
                       "source": "auto"})
    # merge points separated by < 2 s (a single rally with a long lob/glass sequence)
    merged: list[dict] = []
    for p in points:
        if merged and p["start"] - merged[-1]["end"] < 2.0:
            merged[-1]["end"] = p["end"]
            merged[-1]["impacts"] += p["impacts"]
        else:
            merged.append(p)
    if not merged and duration <= 90:
        # short clip without a clear audio rhythm: treat the clip as one candidate point
        merged = [{"start": 0.0, "end": round(duration, 2), "impacts": len(ts), "confidence": "low", "source": "auto"}]
    return merged


# ---------------------------------------------------------------------------------------------
# Is a candidate interval actually play?
#
# Audio alone is not evidence of play: on the wide sample clip the audio proposal (0.5-24.4 s)
# covered 19 s in which a player was collecting a ball, with impact-like sounds from elsewhere.
# The visual check below asks a narrow question: around each impact, did someone on EACH side of
# the net move? During a pause typically one person walks and the rest stand.
# It is a heuristic that has been checked on one clip only. Its result is stored as evidence and
# shown to the user; the web app does not issue tactical findings on the strength of it unless
# an operator switches that on (AUTO_CONFIRM_POINTS). By default a person confirms each point.
# ---------------------------------------------------------------------------------------------
MOVE_SPEED = 1.0  # m/s on the court plane
IMPACT_WINDOW = (-0.5, 1.5)  # s around an impact in which a reaction is expected
MIN_CORROBORATED_IMPACTS = 4
MIN_BOTH_SIDES_FRAC = 0.6


def _speeds(track: dict) -> list[tuple[float, float]]:
    """(time, court speed m/s) from a track's rows [t, x1, y1, x2, y2, conf, X, Y, flags], ~1 s baseline."""
    pts = [(r[0], r[6], r[7]) for r in track["frames"] if (r[8] & 4) and r[6] is not None]
    out, j = [], 0
    for i, (t, x, y) in enumerate(pts):
        while j < i and t - pts[j][0] > 1.0:
            j += 1
        t0, x0, y0 = pts[j]
        if 0.4 <= t - t0 <= 1.2:
            out.append((t, float(np.hypot(x - x0, y - y0)) / (t - t0)))
    return out


def corroborate(points: list[dict], tracks: list[dict], onsets: list[dict]) -> list[dict]:
    """Attach `play` evidence to each candidate point. Never changes boundaries."""
    sides: dict[str, list[list[tuple[float, float]]]] = {"near": [], "far": []}
    for tr in tracks:
        if tr.get("side") in sides and tr.get("on_court_frac", 0) >= 0.5:
            sides[tr["side"]].append(_speeds(tr))
    measurable = bool(sides["near"]) and bool(sides["far"])

    def moved(side: str, a: float, b: float) -> bool:
        return any(any(a <= t <= b and v >= MOVE_SPEED for t, v in sp) for sp in sides[side])

    for p in points:
        imp = [o["t"] for o in onsets if p["start"] <= o["t"] <= p["end"]]
        if not measurable:
            p["play"] = {"status": "unverified", "reason": "no_court_positions", "impacts": len(imp), "both_sides": 0}
            continue
        both = sum(1 for t in imp if moved("near", t + IMPACT_WINDOW[0], t + IMPACT_WINDOW[1])
                   and moved("far", t + IMPACT_WINDOW[0], t + IMPACT_WINDOW[1]))
        ok = len(imp) >= MIN_CORROBORATED_IMPACTS and both / max(len(imp), 1) >= MIN_BOTH_SIDES_FRAC
        p["play"] = {"status": "corroborated" if ok else "unverified",
                     "reason": None if ok else ("few_impacts" if len(imp) < MIN_CORROBORATED_IMPACTS else "one_sided_motion"),
                     "impacts": len(imp), "both_sides": both}
    return points
