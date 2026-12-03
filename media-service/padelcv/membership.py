"""Who belongs to the filmed court.

A club camera sees the neighbouring courts through the glass, people on the walkway, and reflections. The
tracker follows all of them. Whether a track is a player of the filmed court is decided here, once, from where
the feet stand over time; everything downstream (the player picker, movement features, the coach) uses only
members. A track that cannot be decided is "unknown": never offered as a player, never used as evidence, and
never used to fill an empty slot.

This is separate from tracking quality, from the metric calibration and from visibility: a member can be
badly tracked or half out of the picture and still be a member.
"""
from __future__ import annotations

IN_X = (-0.3, 10.3)
IN_Y = (-0.3, 20.5)
MEMBER_FRAC, OUTSIDER_FRAC = 0.7, 0.4
MIN_SECONDS = 1.0
FOREGROUND_H = 0.35  # of the picture height: somebody this large with the feet below the frame is on the near side


def classify(track: dict, frame_h: int) -> dict:
    """{"member": True | False | None, "in_frac": float, "reason": str} for a track with rows
    [t, x1, y1, x2, y2, conf, X, Y, flags] (flags: 1 feet cut by the frame, 4 court position valid)."""
    rows = track["frames"]
    if not rows:
        return {"member": None, "in_frac": 0.0, "reason": "empty"}
    cut = [r for r in rows if r[8] & 1]
    seen = [r for r in rows if not (r[8] & 1)]
    if len(cut) >= 0.6 * len(rows):
        tall = sum(1 for r in cut if (r[4] - r[2]) >= FOREGROUND_H * frame_h)
        if tall >= 0.6 * len(cut):
            return {"member": True, "in_frac": 1.0, "reason": "foreground"}
        return {"member": None, "in_frac": 0.0, "reason": "feet_not_visible"}
    inside = sum(1 for r in seen if r[6] is not None and IN_X[0] <= r[6] <= IN_X[1] and IN_Y[0] <= r[7] <= IN_Y[1])
    frac = inside / max(1, len(seen))
    if not any(r[8] & 4 for r in rows) and not any(r[6] is not None for r in rows):
        # no calibration at all for this track's time: membership cannot be decided from the floor
        return {"member": None, "in_frac": 0.0, "reason": "no_court_positions"} if track.get("median_court") is None and track.get("side") is None and frac == 0 and _uncalibrated(track) else {"member": False, "in_frac": 0.0, "reason": "outside_court"}
    if frac >= MEMBER_FRAC and rows[-1][0] - rows[0][0] >= MIN_SECONDS:
        return {"member": True, "in_frac": round(frac, 3), "reason": "feet_in_court"}
    if frac < OUTSIDER_FRAC:
        return {"member": False, "in_frac": round(frac, 3), "reason": "outside_court"}
    return {"member": None, "in_frac": round(frac, 3), "reason": "short" if frac >= MEMBER_FRAC else "partly_outside"}


def _uncalibrated(track: dict) -> bool:
    return bool(track.get("uncalibrated"))


# ---------------------------------------------------------------------------------------------
# Player slots: the four people of the filmed court, each owning the track fragments that are them.
#
# Tracking loses a player who leaves the picture, is hidden behind a partner or is swallowed by a shadow,
# and finds them again under a new id. Sorting those ids is not a job for the user. Here every member
# fragment is given to one of two slots on its side of the net: never to a slot whose player is seen at
# the same time, and otherwise to the one whose player was last seen nearest. A fragment that fits neither
# (a third person on that side) stays unassigned. No appearance or face matching is involved.
# ---------------------------------------------------------------------------------------------
TOGETHER_S = 1.0
MAX_SPEED = 7.0  # m/s: farther than this from where the slot's player was last seen is somebody else


def _ends(track: dict):
    pts = [(r[0], r[6], r[7]) for r in track["frames"] if r[6] is not None]
    return (pts[0], pts[-1]) if pts else (None, None)


def _overlap(a: dict, b: dict) -> float:
    return min(a["end"], b["end"]) - max(a["start"], b["start"])


def _link_cost(chain: list[dict], tr: dict) -> float | None:
    """How well `tr` continues `chain` (lower is better); None when it cannot be the same person."""
    if any(_overlap(tr, o) >= TOGETHER_S for o in chain):
        return None
    first, _ = _ends(tr)
    _, last = _ends(chain[-1])
    if first is None or last is None:
        return 3.0
    gap = max(0.0, first[0] - last[0])
    d = ((first[1] - last[1]) ** 2 + (first[2] - last[2]) ** 2) ** 0.5
    # positions at the far wall jitter by a metre or two, so an immediate hand-over gets a second of slack
    if d / max(1.0, gap) > MAX_SPEED:
        return None
    return d + 0.3 * gap  # metres, plus a preference for the chain that was seen most recently


def assign_players(tracks: list[dict]) -> list[dict]:
    """[{"slot": "near1", "side": "near", "tracks": [ids], "seconds": float}], at most two per side.

    Fragments are chained in time order: each continues the chain whose player was last seen nearest and is
    not in view at the same moment, or starts a new chain. The two chains seen longest are the two players of
    that side; a further chain (a third person, a stray detection) is left out rather than squeezed in."""
    out = []
    for side in ("near", "far"):
        mem = sorted([t for t in tracks if t.get("member") and t.get("side") == side], key=lambda t: t["start"])
        chains: list[list[dict]] = []
        for tr in mem:
            costs = [(c, k) for k, ch in enumerate(chains) if (c := _link_cost(ch, tr)) is not None]
            if costs:
                chains[min(costs)[1]].append(tr)
            else:
                chains.append([tr])
        chains.sort(key=lambda ch: -sum(t["end"] - t["start"] for t in ch))
        for k, ch in enumerate(chains[:2]):
            out.append({"slot": f"{side}{k + 1}", "side": side, "tracks": [t["id"] for t in ch],
                        "seconds": round(sum(t["end"] - t["start"] for t in ch), 1)})
    return out


def picker_frame(tracks: list[dict], players: list[dict], duration: float, play: list[tuple[float, float]] = ()) -> float | None:
    """The moment at which the most players are in view at once: the frame to pick from. Among equals, a moment
    of play wins (people stand where they play, not at the bench), then the one where they are largest."""
    owner = {tid: p["slot"] for p in players for tid in p["tracks"]}
    best, best_t = None, None
    by_t: dict[float, dict[str, float]] = {}
    for tr in tracks:
        slot = owner.get(tr["id"])
        if not slot:
            continue
        for r in tr["frames"]:
            if r[8] & 2:  # at the frame edge: half a person
                continue
            t = round(r[0] * 2) / 2
            by_t.setdefault(t, {})[slot] = max(by_t.get(t, {}).get(slot, 0.0), (r[4] - r[2]) * r[5])
    for t, seen in by_t.items():
        score = (len(seen), any(a <= t <= b for a, b in play), min(seen.values()))
        if best is None or score > best:
            best, best_t = score, t
    return best_t
