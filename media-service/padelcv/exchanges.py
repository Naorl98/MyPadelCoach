"""Exchanges: which parts of the clip are play on the filmed court, and which one to show first.

Two things are kept apart that the earlier proposer mixed:
  * the timeline: every part of the clip gets a state (play, preparation, pause, ball collection, uncertain);
  * the boundaries of an exchange, which run from its first to its last hit and carry no playback padding.

Evidence. A hit on the filmed court is louder than the hall around it: measured as the peak of the impact
above the clip's own noise floor (`db`), that separated annotated play from pauses better than the relative
onset strength used before (AUC 0.89 / 1.00 / 0.67 against 0.78 / 0.67 / 0.69 on the three annotated clips,
lab/exchange_eval.py). Sound nominates; the court validates: an exchange is "supported" only when its hits are
loud in absolute terms, come in a rally rhythm, and players of the filmed court are in view while it lasts.
Anything weaker is "uncertain": it is shown on the timeline and never coached.

Tried and dropped (docs/analysis-decisions.md): small bright moving blobs linked into flights (AUC 0.44-0.68),
a swing of a tracked player at the instant of the sound (0.49-0.72), both-sides-moving (0.22-0.87).

There is no fallback that calls the whole file a point. A clip with no supported exchange has none.
"""
from __future__ import annotations

import numpy as np

HIT_FLOOR_DB = 18.0  # an impact this far above the noise floor starts to count
STRONG_DB = 26.0  # a hit on the filmed court, in absolute terms (neighbouring courts are behind glass)
WINDOW_S = 1.5
SEED, KEEP = 0.5, 0.3  # of the clip's loudest moment
STEP = 0.25
MAX_GAP_S = 3.5  # lob + glass rarely leaves a longer silence inside a rally
ATTACH_GAP_S = 1.5  # hits this close together join a quieter stretch to the exchange beside it
MIN_HITS, MIN_STRONG = 3, 2
EDGE_S = 1.0  # an exchange this close to the start or end of the file may be cut off
PREP_S = 1.5
MIN_PRESENCE = 0.5  # share of an exchange with a player of the filmed court in view (a ball-following crop shows one)


def hit_levels(x: np.ndarray, onsets: list[dict], sr: int = 16000) -> list[dict]:
    """Adds `db` to each onset: peak of the impact above the clip's median level (first difference, 10 ms)."""
    hop = sr // 100
    n = len(x) // hop
    if n < 10:
        return [{**o, "db": 0.0} for o in onsets]
    d = np.diff(x[: n * hop], prepend=0.0)
    e = 10 * np.log10((d.reshape(n, hop) ** 2).mean(1) + 1e-10)
    floor = float(np.median(e))
    out = []
    for o in onsets:
        i = int(round(o["t"] * 100))
        seg = e[max(0, i - 2): i + 4]
        out.append({**o, "db": round(float(seg.max() - floor), 1) if len(seg) else 0.0})
    return out


def _level(o: dict) -> float:
    # clips processed before `db` existed carry only the relative strength; they get no supported exchange
    return float(o.get("db", 0.0))


def _runs(onsets: list[dict], duration: float) -> list[tuple[float, float, bool]]:
    """Stretches where impacts stay loud; `dense` marks those that reach half of the clip's loudest moment."""
    ts = np.arange(0.0, max(duration, STEP), STEP)
    mid = ts + STEP / 2
    L = np.zeros(len(ts))
    for o in onsets:
        w = max(0.0, _level(o) - HIT_FLOOR_DB)
        if w > 0:
            L[np.abs(mid - o["t"]) <= WINDOW_S] += w
    if not len(L) or L.max() <= 0:
        return []
    ref = float(L.max()) if duration <= 180 else float(np.percentile(L[L > 0], 98))
    keep, seed = L >= KEEP * ref, L >= SEED * ref
    runs: list[list[float]] = []
    i = 0
    while i < len(L):
        if not keep[i]:
            i += 1
            continue
        j = i
        while j + 1 < len(L) and keep[j + 1]:
            j += 1
        runs.append([float(ts[i]), float(min(duration, ts[j] + STEP)), bool(seed[i: j + 1].any())])
        i = j + 1
    return [(a, b, dense) for a, b, dense in runs]


def presence(members: list[dict], a: float, b: float, hz: float = 10.0) -> float:
    """Share of [a, b] in which a player of the filmed court has a detection."""
    n = max(1, int(round((b - a) * hz)))
    cnt = np.zeros(n + 1)
    for tr in members:
        seen = np.zeros(n + 1, bool)
        for r in tr["frames"]:
            if a <= r[0] <= b:
                seen[min(n, int(round((r[0] - a) * hz)))] = True
        cnt += seen
    return float((cnt >= 1).mean())


def _walk(members: list[dict], a: float, b: float) -> list[float]:
    """Path length on the court (m) of each member inside [a, b], from positions about 1 s apart."""
    out = []
    for tr in members:
        pts = [(r[0], r[6], r[7]) for r in tr["frames"] if a <= r[0] <= b and r[6] is not None]
        d, last = 0.0, None
        for t, x, y in pts:
            if last is None or t - last[0] >= 1.0:
                if last is not None and t - last[0] <= 2.5:
                    d += float(np.hypot(x - last[1], y - last[2]))
                last = (t, x, y)
        out.append(d)
    return out


def find_exchanges(onsets: list[dict], duration: float, members: list[dict]) -> dict:
    """{"exchanges": [...], "timeline": [...], "featured": {...} | None}. Times in seconds of the playback."""
    exchanges: list[dict] = []
    for a, b, dense in _runs(onsets, duration):
        hits = [o for o in onsets if a <= o["t"] <= b and _level(o) >= HIT_FLOOR_DB]
        if not hits:
            continue
        # a silence longer than a rally allows splits the run; padding never joins two exchanges
        groups: list[list[dict]] = [[hits[0]]]
        for o in hits[1:]:
            if o["t"] - groups[-1][-1]["t"] > MAX_GAP_S:
                groups.append([o])
            else:
                groups[-1].append(o)
        for g in groups:
            strong = [o for o in g if _level(o) >= STRONG_DB]
            if not strong:
                continue
            # boundaries: first strong hit (soft sounds before it are the server bouncing the ball) to the last
            # strong hit, plus a weaker one right after it (the ball dying on the floor or the glass)
            s, e = strong[0]["t"], strong[-1]["t"]
            for o in g:
                if o["t"] > e and o["t"] - e <= 1.2:
                    e = o["t"]
            inside = [o for o in g if s <= o["t"] <= e]
            start, end = round(max(0.0, s - 0.3), 2), round(min(duration, e + 0.6), 2)
            pres = presence(members, start, end) if members else 0.0
            cut_start, cut_end = start <= EDGE_S, end >= duration - EDGE_S
            reasons = []
            if not dense:
                reasons.append("sparse_hits")
            if len(inside) < MIN_HITS:
                reasons.append("few_hits")
            if len([o for o in inside if _level(o) >= STRONG_DB]) < MIN_STRONG:
                reasons.append("quiet_hits")
            if not members:
                reasons.append("no_court_players")
            elif pres < MIN_PRESENCE:
                reasons.append("players_out_of_view")
            exchanges.append({
                "start": start, "end": end, "first_hit": round(s, 2), "last_hit": round(e, 2),
                "hits": len(inside), "strong_hits": len([o for o in inside if _level(o) >= STRONG_DB]),
                "peak_db": round(max(_level(o) for o in inside), 1), "presence": round(pres, 2),
                "state": "uncertain" if reasons else "play", "reasons": reasons,
                "partial": "both" if cut_start and cut_end else "start" if cut_start else "end" if cut_end else None,
            })
    exchanges.sort(key=lambda x: x["start"])
    exchanges = _attach(exchanges, onsets, duration, members)
    timeline = _timeline(exchanges, duration, members)
    return {"exchanges": exchanges, "timeline": timeline, "featured": featured(exchanges)}


def _attach(exchanges: list[dict], onsets: list[dict], duration: float, members: list[dict]) -> list[dict]:
    """A supported exchange reaches as far as hits follow one another without a break of ATTACH_GAP_S.

    The loudest part of a rally is found first; quieter hits before and after it (a lob exchange, the far
    pair hitting) belong to the same rally when they run straight into it. Uncertain stretches that fall
    inside the widened exchange are absorbed by it."""
    hits = sorted(o["t"] for o in onsets if _level(o) >= HIT_FLOOR_DB)
    strong = {o["t"] for o in onsets if _level(o) >= STRONG_DB}
    out: list[dict] = []
    for x in exchanges:
        if x["state"] != "play":
            out.append(x)
            continue
        s, e = x["first_hit"], x["last_hit"]
        # walk outwards hit by hit; keep only as far as the last strong hit reached. Soft sounds before the
        # first strong hit of a point are the server bouncing the ball, not the rally.
        reach = s
        for t in reversed([t for t in hits if t < s]):
            if reach - t > ATTACH_GAP_S:
                break
            reach = t
            if t in strong:
                s = t
        reach = e
        for t in [t for t in hits if t > e]:
            if t - reach > ATTACH_GAP_S:
                break
            reach = t
            if t in strong:
                e = t
        start, end = round(max(0.0, s - 0.3), 2), round(min(duration, e + 0.6), 2)
        cs, ce = start <= EDGE_S, end >= duration - EDGE_S
        inside = [t for t in hits if s <= t <= e]
        out.append({**x, "start": start, "end": end, "first_hit": round(s, 2), "last_hit": round(e, 2), "hits": len(inside),
                    "strong_hits": len([t for t in inside if t in strong]),
                    "presence": round(presence(members, start, end), 2) if members else 0.0,
                    "partial": "both" if cs and ce else "start" if cs else "end" if ce else None})
    play = [x for x in out if x["state"] == "play"]
    kept = [x for x in out if x["state"] == "play" or not any(p["start"] <= x["first_hit"] and x["last_hit"] <= p["end"] for p in play)]
    # two supported exchanges that grew into each other are one
    merged: list[dict] = []
    for x in kept:
        m = merged[-1] if merged else None
        if m and m["state"] == "play" and x["state"] == "play" and x["first_hit"] <= m["last_hit"] + ATTACH_GAP_S:
            m.update({"end": max(m["end"], x["end"]), "last_hit": max(m["last_hit"], x["last_hit"]), "peak_db": max(m["peak_db"], x["peak_db"])})
            ins = [t for t in hits if m["first_hit"] <= t <= m["last_hit"]]
            m.update({"hits": len(ins), "strong_hits": len([t for t in ins if t in strong]),
                      "partial": "both" if m["start"] <= EDGE_S and m["end"] >= duration - EDGE_S else "start" if m["start"] <= EDGE_S else "end" if m["end"] >= duration - EDGE_S else None})
        else:
            merged.append(x)
    return merged


# --- a file without sound -------------------------------------------------------------------------------
PAN_MOVING_PX_S = 30.0  # the window of a ball-following export travelling this fast is following something
PAN_MIN_S = 1.5


TURN_AMP = 0.10  # of the picture width: the window has to travel this far on both sides of a turning point
TURN_REACH_S = 2.0  # ... within this long before and after it
TURN_REST = 0.03  # of the picture width: the window counts as resting while it stays this close to the extreme
TURN_SHARP_S = 0.8  # a ball that is hit comes straight back; one that is fetched lies there first
TURN_JOIN_S = 7.0  # two turns this close are one exchange (the shots between them were played where the window stood still)
TURN_LEAD_S, TURN_TAIL_S = 1.5, 1.5  # the ball flying to the first turn and away from the last
MIN_TURNS = 2


def window_turns(offsets: list, fps: float, view_w: int) -> list[dict]:
    """Moments at which the window of a ball-following export turns around: [{"t", "rest", "sharp"}].

    The window follows the ball sideways. Where it travels a tenth of the picture one way and at once as far back,
    the ball reached somebody and was hit: on the three ball-following sample clips all eight such turns lie inside
    annotated play, none in the pauses (docs/analysis-decisions.md, 5b). A turn at which the window rests is a
    ball that lay there and was picked up, or the window drifting home; it is reported and never counted."""
    if not offsets or len(offsets) <= fps or view_w <= 0:
        return []
    x = np.asarray(offsets, float)[:, 0]
    k = max(1, int(round(fps * 0.2)))
    xs = np.convolve(np.pad(x, k, mode="edge"), np.ones(2 * k + 1) / (2 * k + 1), "valid")
    n, r, amp, rest = len(xs), int(TURN_REACH_S * fps), TURN_AMP * view_w, TURN_REST * view_w
    out: list[dict] = []
    i = 1
    while i < n - 1:
        for sign in (1, -1):
            a, b = max(0, i - r), min(n, i + r + 1)
            seg = sign * xs[a:b]
            before, after = seg[: i - a], seg[i - a + 1:]
            v = sign * xs[i]
            if not len(before) or not len(after) or v < seg.max() - 1e-9 or v - before.min() < amp or v - after.min() < amp:
                continue
            j0 = j1 = i
            while j0 > 0 and abs(xs[j0 - 1] - xs[i]) <= rest:
                j0 -= 1
            while j1 < n - 1 and abs(xs[j1 + 1] - xs[i]) <= rest:
                j1 += 1
            held = (j1 - j0) / fps
            out.append({"t": round((j0 + j1) / 2 / fps, 2), "rest": round(held, 2), "sharp": held <= TURN_SHARP_S})
            i = j1
            break
        i += 1
    return out


def _in_view(people: list[dict], t: float, slack: float = 0.5) -> bool:
    return any(abs(r[0] - t) <= slack for tr in people for r in tr["frames"])


def silent_stretches(offsets: list, fps: float, duration: float, members: list[dict], view_w: int = 0,
                     court_people: list[dict] | None = None) -> dict:
    """What can be said without sound.

    Hits cannot be heard. A ball-following export still tells where its window travelled, and the window also
    follows a ball that is handed over or fetched, so travelling alone supports nothing: those stretches are
    offered as uncertain. What does support an exchange is the window turning around sharply at least twice, with
    somebody of the filmed court in the picture at each turn and players of the court in view while it lasts. That
    exchange runs from the first to the last such turn. Nothing is called a pause here: play where the window
    stands still (the far pair hitting down the middle) leaves no trace."""
    people = court_people if court_people is not None else members
    turns = [t for t in window_turns(offsets, fps, view_w) if t["sharp"] and _in_view(people, t["t"])]
    exchanges: list[dict] = []
    groups: list[list[dict]] = []
    for t in turns:
        if groups and t["t"] - groups[-1][-1]["t"] <= TURN_JOIN_S:
            groups[-1].append(t)
        else:
            groups.append([t])
    sides = {m.get("side") for m in members}
    for g in groups:
        s, e = g[0]["t"], g[-1]["t"]
        start, end = round(max(0.0, s - TURN_LEAD_S), 2), round(min(duration, e + TURN_TAIL_S), 2)
        pres = presence(members, start, end) if members else 0.0
        reasons = []
        if len(g) < MIN_TURNS:
            reasons.append("no_sound")
        if not members:
            reasons.append("no_court_players")
        elif pres < MIN_PRESENCE:
            reasons.append("players_out_of_view")
        elif not {"near", "far"} <= sides:
            reasons.append("one_pair_in_view")
        cs, ce = start <= EDGE_S, end >= duration - EDGE_S
        exchanges.append({"start": start, "end": end, "first_hit": s, "last_hit": e, "hits": 0, "strong_hits": 0, "turns": len(g),
                          "peak_db": 0.0, "presence": round(pres, 2), "state": "uncertain" if reasons else "play",
                          "reasons": reasons, "basis": "window",
                          "partial": "both" if cs and ce else "start" if cs else "end" if ce else None})
    play = [x for x in exchanges if x["state"] == "play"]
    if offsets and len(offsets) > fps:
        off = np.asarray(offsets, float)
        speed = np.hypot(*np.diff(off, axis=0).T) * fps
        b = max(1, int(round(fps / 2)))
        moving = [float(speed[i:i + b].mean()) >= PAN_MOVING_PX_S for i in range(0, len(speed), b)]
        runs: list[list[float]] = []
        for k, m in enumerate(moving):
            if not m:
                continue
            a, e = k * b / fps, min(duration, (k + 1) * b / fps)
            if runs and a - runs[-1][1] <= MAX_GAP_S:
                runs[-1][1] = e
            else:
                runs.append([a, e])
        for a, e in runs:
            # what a supported exchange already covers is not offered again; the rest of the stretch still is
            for p in play:
                if p["start"] <= a + 0.5 and e <= p["end"] + 0.5:
                    a = e
                elif a < p["start"] < e <= p["end"] + 0.5:
                    e = p["start"]
                elif p["start"] <= a + 0.5 and a < p["end"] < e:
                    a = p["end"]
            if e - a < PAN_MIN_S or any(x["state"] != "play" and x["start"] < e and a < x["end"] for x in exchanges):
                continue
            start, end = round(a, 2), round(e, 2)
            cs, ce = start <= EDGE_S, end >= duration - EDGE_S
            exchanges.append({"start": start, "end": end, "first_hit": start, "last_hit": end, "hits": 0, "strong_hits": 0, "turns": 0,
                              "peak_db": 0.0, "presence": round(presence(members, start, end), 2) if members else 0.0,
                              "state": "uncertain", "reasons": ["no_sound"], "basis": "window",
                              "partial": "both" if cs and ce else "start" if cs else "end" if ce else None})
    exchanges.sort(key=lambda x: x["start"])
    timeline = [{"start": x["start"], "end": x["end"], "state": x["state"], "inferred": x["state"] != "play"} for x in exchanges]
    return {"exchanges": exchanges, "timeline": timeline, "featured": featured(exchanges)}


def featured(exchanges: list[dict]) -> dict | None:
    """The exchange to show first: the last supported one. Recency ranks; it does not establish play."""
    play = [(i, x) for i, x in enumerate(exchanges) if x["state"] == "play"]
    if not play:
        return None
    i, x = play[-1]
    later = [y for y in exchanges[i + 1:] if y["state"] != "play"]
    reason = "last_supported"
    if later:
        reason = "later_uncertain"  # something after it sounded like play but was not supported
    elif x["partial"] in ("end", "both"):
        reason = "last_supported_cut_off"
    return {"index": i, "start": x["start"], "end": x["end"], "reason": reason, "partial": x["partial"]}


def _timeline(exchanges: list[dict], duration: float, members: list[dict]) -> list[dict]:
    out: list[dict] = []
    t = 0.0

    def gap(a: float, b: float, before_play: bool) -> None:
        if b - a < 0.05:
            return
        prep = min(PREP_S, b - a) if before_play else 0.0
        if b - prep - a >= 0.05:
            walked = sorted(_walk(members, a, b - prep), reverse=True) if members else []
            # one person covering ground while the others stay put is somebody fetching a ball. Inferred.
            collect = len(walked) >= 2 and walked[0] >= 6.0 and walked[1] < 0.5 * walked[0]
            out.append({"start": round(a, 2), "end": round(b - prep, 2), "state": "ball_collection" if collect else "pause",
                        "inferred": True})
        if prep >= 0.05:
            out.append({"start": round(b - prep, 2), "end": round(b, 2), "state": "preparation", "inferred": True})

    for x in exchanges:
        gap(t, x["start"], x["state"] == "play" and x["partial"] not in ("start", "both"))
        out.append({"start": x["start"], "end": x["end"], "state": x["state"], "inferred": False})
        t = x["end"]
    gap(t, duration, False)
    return out


def as_points(exchanges: list[dict]) -> list[dict]:
    """The same exchanges in the shape the web app has always stored as points (backward compatible)."""
    out = []
    for x in exchanges:
        out.append({
            "start": x["start"], "end": x["end"], "impacts": x["hits"], "source": "auto", "method": "exchange",
            "confidence": "medium" if x["state"] == "play" else "low",
            "play": {"v": 2, "status": "supported" if x["state"] == "play" else "uncertain",
                     "reason": (x["reasons"] or [None])[0], "impacts": x["hits"], "both_sides": 0,
                     "strong": x["strong_hits"], "presence": x["presence"], "partial": x["partial"],
                     # what established it: hits that were heard, or (a silent file) the ball-following window turning
                     "basis": x.get("basis", "sound"), "turns": x.get("turns", 0)},
        })
    return out
