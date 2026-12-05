"""Exchange detection and target-court membership on constructed cases (the club-replay situations)."""
from padelcv.exchanges import as_points, find_exchanges
from padelcv.membership import assign_players, classify

H = 512


def hits(*spec):
    """(t, db) pairs -> onsets"""
    return [{"t": t, "strength": 3.0, "db": db} for t, db in spec]


def rally(t0, n, gap=1.2, db=32.0):
    return [(round(t0 + i * gap, 2), db) for i in range(n)]


def track(tid, t0, t1, x, y, hz=10, cut=False, h=120):
    rows = []
    n = int((t1 - t0) * hz) + 1
    for i in range(n):
        t = round(t0 + i / hz, 2)
        inside = x is not None
        rows.append([t, 100, 200, 140, 200 + h, 0.9, x, y, (1 if cut else 0) | (4 if inside else 0)])
    side = None if y is None else ("far" if y < 10 else "near")
    return {"id": tid, "start": t0, "end": t1, "n": len(rows), "side": side, "median_court": None if x is None else [x, y], "frames": rows}


def four(dur=30.0):
    ts = [track(1, 0, dur, 3, 16), track(2, 0, dur, 7, 15), track(3, 0, dur, 3, 4), track(4, 0, dur, 7, 5)]
    for t in ts:
        t["member"] = classify(t, H)["member"]
    return ts


def test_rally_that_ends_ten_seconds_before_the_file_does():
    r = find_exchanges(hits(*rally(8, 8)), 30.0, four())
    ex = r["exchanges"]
    assert len(ex) == 1 and ex[0]["state"] == "play" and ex[0]["partial"] is None
    assert 7.5 <= ex[0]["start"] <= 8.0 and 16.4 <= ex[0]["end"] <= 17.2
    assert r["featured"]["reason"] == "last_supported"
    assert r["timeline"][-1]["state"] == "pause" and r["timeline"][-1]["end"] == 30.0  # the last seconds are not play


def test_two_rallies_with_a_pause_stay_two_and_the_last_is_featured():
    r = find_exchanges(hits(*rally(1.5, 6), *rally(18, 5)), 30.0, four())
    play = [x for x in r["exchanges"] if x["state"] == "play"]
    assert len(play) == 2 and play[0]["end"] < play[1]["start"]
    assert r["featured"]["index"] == 1 and r["featured"]["start"] == play[1]["start"]
    states = [s["state"] for s in r["timeline"]]
    assert "pause" in states and "preparation" in states


def test_clip_that_begins_in_mid_point_and_one_that_is_cut_off():
    r = find_exchanges(hits(*rally(0.2, 5)), 30.0, four())
    assert r["exchanges"][0]["partial"] == "start"
    assert r["timeline"][0]["state"] == "play"  # no invented preparation before a rally that was already running
    r = find_exchanges(hits(*rally(24, 5)), 30.0, four())
    assert r["exchanges"][0]["partial"] == "end" and r["featured"]["reason"] == "last_supported_cut_off"


def test_final_sound_from_another_court_is_not_the_featured_exchange():
    # a rally, then quieter impacts from behind the glass at the end of the file
    r = find_exchanges(hits(*rally(5, 6), (25.0, 21.0), (26.1, 22.0), (27.0, 20.0), (28.2, 21.0)), 30.0, four())
    play = [x for x in r["exchanges"] if x["state"] == "play"]
    assert len(play) == 1 and play[0]["end"] < 13
    assert r["featured"]["start"] == play[0]["start"]


def test_last_stretch_is_ambiguous_and_an_earlier_one_is_clear():
    r = find_exchanges(hits(*rally(3, 7), (24.0, 30.0), (25.2, 27.0)), 30.0, four())
    f = r["featured"]
    assert f["start"] < 4 and f["reason"] == "later_uncertain"
    assert r["exchanges"][-1]["state"] == "uncertain"


def test_nothing_reliable_gives_no_exchange_and_no_whole_file_point():
    for onsets in ([], hits((4.0, 12.0), (9.0, 15.0), (20.0, 14.0)), [{"t": 3.0, "strength": 4.0}, {"t": 4.0, "strength": 4.0}]):
        r = find_exchanges(onsets, 30.0, four())
        assert r["exchanges"] == [] and r["featured"] is None and as_points(r["exchanges"]) == []
        assert r["timeline"] == [{"start": 0.0, "end": 30.0, "state": "pause", "inferred": True}]


def test_loud_hits_on_an_empty_court_are_not_supported():
    r = find_exchanges(hits(*rally(5, 6)), 30.0, [])
    assert r["exchanges"][0]["state"] == "uncertain" and "no_court_players" in r["exchanges"][0]["reasons"]
    assert r["featured"] is None


def test_a_long_silence_splits_and_padding_does_not_join():
    r = find_exchanges(hits(*rally(2, 4), *rally(11.5, 4)), 30.0, four())
    play = [x for x in r["exchanges"] if x["state"] == "play"]
    assert len(play) == 2


def test_soft_bounces_before_the_serve_are_not_part_of_the_exchange():
    r = find_exchanges(hits((15.2, 22.0), (15.9, 23.0), (16.6, 21.0), *rally(17.5, 5)), 30.0, four())
    assert r["exchanges"][0]["first_hit"] == 17.5


def test_points_carry_the_evidence_the_web_app_reads():
    p = as_points(find_exchanges(hits(*rally(8, 6)), 30.0, four())["exchanges"])[0]
    assert p["play"]["v"] == 2 and p["play"]["status"] == "supported" and p["source"] == "auto"


def test_membership_and_player_slots():
    inside, neighbour = track(1, 0, 20, 5, 15), track(2, 0, 20, None, None)
    passer = track(3, 0, 20, 5, 15)
    for r in passer["frames"][: int(len(passer["frames"]) * 0.7)]:
        r[6], r[7], r[8] = None, None, 0
    near_cut = track(4, 0, 20, None, None, cut=True, h=300)
    assert classify(inside, H)["member"] is True
    assert classify(neighbour, H)["member"] is False
    assert classify(passer, H)["member"] is False
    assert classify(near_cut, H)["member"] is True and classify(near_cut, H)["reason"] == "foreground"
    # one player lost and found again, a partner seen at the same time, and a third person who fits nowhere
    a, a2, b, c = track(10, 0, 8, 3, 16), track(11, 9, 20, 3.5, 16), track(12, 0, 20, 7, 15), track(13, 2, 18, 5, 14)
    for t in (a, a2, b, c):
        t["member"] = True
    slots = assign_players([a, a2, b, c])
    assert len(slots) == 2
    assert sorted(map(sorted, (s["tracks"] for s in slots))) == [[10, 11], [12]]


def test_picker_frame_prefers_a_moment_of_play():
    from padelcv.membership import picker_frame
    row = lambda t: [t, 100, 100, 140, 220, 0.9, 5.0, 5.0, 4]
    tracks = [{"id": i, "frames": [row(t / 2) for t in range(0, 60)]} for i in (1, 2, 3, 4)]
    players = [{"slot": s, "tracks": [i]} for i, s in zip((1, 2, 3, 4), ("near1", "near2", "far1", "far2"))]
    t = picker_frame(tracks, players, 30.0, [(18.0, 23.0)])
    assert 18.0 <= t <= 23.0
    assert picker_frame(tracks, players, 30.0) is not None


# --- a file without sound (a chat-app copy of a ball-following export keeps an empty sound track) ---
def test_without_sound_nothing_is_called_play_or_pause_and_the_followed_stretch_is_offered():
    from padelcv.exchanges import silent_stretches
    fps, dur = 30, 24.8
    x, off = 660.0, []
    for i in range(int(dur * fps)):
        t = i / fps
        if 3.5 <= t < 6.5 or 8.5 <= t < 14.0:  # the window travels, pauses 2 s, travels again
            x -= 6.0 if int(t * 2) % 2 == 0 else -6.0
        off.append([x, 0])
    found = silent_stretches(off, fps, dur, [])
    assert [(e["start"], e["end"], e["state"], e["reasons"]) for e in found["exchanges"]] == [(3.5, 14.0, "uncertain", ["no_sound"])]
    assert found["featured"] is None
    assert all(s["state"] == "uncertain" for s in found["timeline"])  # no "pause" is claimed
    p = as_points(found["exchanges"])[0]
    assert p["play"]["status"] == "uncertain" and p["play"]["reason"] == "no_sound"
    # a fixed camera, or a window that does not move: nothing to offer, and still no pause
    assert silent_stretches([], fps, dur, []) == {"exchanges": [], "timeline": [], "featured": None}
    assert silent_stretches([[660, 0]] * int(dur * fps), fps, dur, [])["exchanges"] == []


def test_an_empty_sound_track_counts_as_no_sound(tmp_path, monkeypatch):
    import numpy as np
    from padelcv import pipeline
    ing = pipeline.Ingest(str(tmp_path), "x.mp4", pipeline.IngestOptions(kind="clip"), lambda *_: None)
    monkeypatch.setattr(ing, "_pb", lambda: {"has_audio": True})
    monkeypatch.setattr(pipeline, "read_audio", lambda _p: np.full(16000 * 5, 3e-5, np.float32))  # -90 dB
    assert ing.stage_audio() == {"has_audio": False, "silent_track": True, "onsets": []}
    rng = np.random.default_rng(0)
    monkeypatch.setattr(pipeline, "read_audio", lambda _p: (rng.standard_normal(16000 * 5) * 0.01).astype(np.float32))
    assert ing.stage_audio()["has_audio"] is True


def _window(fps, dur, legs):
    """Offsets of a ball-following window: `legs` are (t0, t1, x0, x1) pieces; it stands still between them."""
    x, out = legs[0][2], []
    for i in range(int(dur * fps)):
        t = i / fps
        for t0, t1, a, b in legs:
            if t0 <= t <= t1:
                x = a + (b - a) * (t - t0) / (t1 - t0)
        out.append([x, 0.0])
    return out


def test_silent_clip_the_window_turning_twice_at_players_supports_the_exchange():
    # the held-out silent clip (Dec 2026): the window goes to a player and straight back at about 5 s and 12 s
    from padelcv.exchanges import silent_stretches, window_turns
    fps, dur, w = 30.0, 25.0, 512
    off = _window(fps, dur, [(3.5, 5.0, 660, 240), (5.2, 7.0, 240, 660), (8.5, 11.8, 660, 20), (12.0, 14.0, 20, 660)])
    turns = [t for t in window_turns(off, fps, w) if t["sharp"]]
    assert [round(t["t"]) for t in turns] == [5, 12]
    found = silent_stretches(off, fps, dur, four(dur), w)
    play = [x for x in found["exchanges"] if x["state"] == "play"]
    assert len(play) == 1 and play[0]["turns"] == 2 and play[0]["basis"] == "window"
    assert 3.0 <= play[0]["start"] <= 4.0 and 13.0 <= play[0]["end"] <= 14.0
    assert found["featured"]["start"] == play[0]["start"], "featured although the clip ends with eleven seconds of pause"
    p = as_points(found["exchanges"])[0]["play"]
    assert p["status"] == "supported" and p["basis"] == "window" and p["turns"] == 2
    # nobody of the filmed court in the picture: the same travel supports nothing
    assert all(x["state"] == "uncertain" for x in silent_stretches(off, fps, dur, [], w)["exchanges"])
    # only one pair in view is not a rally
    near_only = [t for t in four(dur) if t["side"] == "near"]
    assert all(x["state"] == "uncertain" for x in silent_stretches(off, fps, dur, near_only, w)["exchanges"])


def test_silent_clip_a_ball_that_is_fetched_gives_no_exchange():
    from padelcv.exchanges import silent_stretches
    fps, dur, w = 30.0, 25.0, 512
    # the window follows a ball rolling to the side, rests there while somebody walks over, and comes back: twice
    fetch = _window(fps, dur, [(2.0, 4.0, 660, 200), (6.5, 8.5, 200, 660), (11.0, 13.0, 660, 150), (15.5, 17.5, 150, 660)])
    found = silent_stretches(fetch, fps, dur, four(dur), w)
    assert found["featured"] is None and found["exchanges"] and all(x["state"] == "uncertain" for x in found["exchanges"])
    # one single turn (a serve that was not returned, or a ball thrown back) is not enough either
    once = _window(fps, dur, [(3.5, 5.0, 660, 240), (5.2, 7.0, 240, 660)])
    found = silent_stretches(once, fps, dur, four(dur), w)
    assert found["featured"] is None and all(x["reasons"] == ["no_sound"] for x in found["exchanges"])
