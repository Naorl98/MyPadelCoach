"""The highlight reel: excerpt planning, the opening card's text order, and a render from generated clips."""
import json
import shutil
import subprocess

import numpy as np
import pytest

from padelcv.reel import motion_candidates, plan, render_reel, visual_order

needs_ffmpeg = pytest.mark.skipif(shutil.which("ffmpeg") is None, reason="ffmpeg not installed")


def cand(a, b, score, **kw):
    return {"start": a, "end": b, "score": score, **kw}


def test_plan_varies_sources_and_never_overlaps():
    sources = [
        {"id": "a", "duration": 120, "candidates": [cand(10, 22, 0.9), cand(15, 25, 0.8), cand(60, 70, 0.7)]},
        {"id": "b", "duration": 90, "candidates": [cand(5, 15, 1.4, why="last_exchange"), cand(40, 52, 0.6, uncertain=True)]},
    ]
    segs = plan(sources, (30.0, 45.0))
    assert segs[0]["source"] == "b" and segs[0]["start"] == 5  # the strongest excerpt opens
    assert {s["source"] for s in segs} == {"a", "b"}
    total = sum(s["end"] - s["start"] for s in segs)
    assert 30 <= total <= 45.01
    for i, x in enumerate(segs):
        for y in segs[i + 1:]:
            if x["source"] == y["source"]:
                assert min(x["end"], y["end"]) - max(x["start"], y["start"]) <= 0.2
    # the mark travels with the excerpt, however it was trimmed to fit
    assert all((s["source"] == "b" and s["end"] == 52) == s["uncertain"] for s in segs)


def test_plan_is_shorter_when_there_is_little_footage_and_empty_without_candidates():
    segs = plan([{"id": "a", "duration": 9, "candidates": [cand(1, 8, 0.5)]}])
    assert len(segs) == 1 and segs[0]["end"] - segs[0]["start"] == 7
    assert plan([{"id": "a", "duration": 50, "candidates": []}]) == []


def test_motion_candidates_are_marked_uncertain_and_skip_still_stretches():
    hz = 4.0
    curve = np.zeros(int(60 * hz), np.float32)
    curve[int(20 * hz):int(30 * hz)] = 1.0  # one busy stretch in a still minute
    cs = motion_candidates(curve, 60.0, hz)
    assert cs and all(c["uncertain"] for c in cs)
    best = max(cs, key=lambda c: c["score"])
    assert best["start"] < 30 and best["end"] > 20


def test_visual_order_keeps_latin_runs_readable_inside_hebrew():
    assert visual_order("VolleyAlley") == "VolleyAlley"
    assert visual_order("נועה") == "העונ"
    out = visual_order("נועה Levi")
    assert "Levi" in out and "העונ" in out and out.index("Levi") < out.index("העונ")


def _clip(path, size, seconds, audio):
    cmd = ["ffmpeg", "-v", "error", "-y", "-f", "lavfi", "-i", f"testsrc2=size={size}:rate=30:duration={seconds}"]
    if audio:
        cmd += ["-f", "lavfi", "-i", f"sine=frequency=440:duration={seconds}", "-c:a", "aac", "-shortest"]
    subprocess.run(cmd + ["-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p", str(path)], check=True)


@needs_ffmpeg
def test_render_landscape_portrait_and_silent_sources(tmp_path):
    land, port = tmp_path / "land.mp4", tmp_path / "port.mov"
    _clip(land, "640x360", 12, True)
    _clip(port, "360x640", 10, False)  # portrait, no sound track
    spec = {
        "title": "נועה לוי", "brand": "VolleyAlley", "mute": False,
        "sources": [{"id": "a", "url": str(land), "analysed": True, "candidates": []}, {"id": "b", "url": str(port), "analysed": True, "candidates": []}],
        "segments": [{"source": "a", "start": 2, "end": 6}, {"source": "b", "start": 1, "end": 5}],
    }
    out = render_reel(spec, str(tmp_path / "wd"))
    assert (out["width"], out["height"]) == (720, 1280)
    assert [s["source"] for s in out["segments"]] == ["a", "b"]
    assert 8.5 <= out["duration"] <= 11.5  # the card and two four-second excerpts
    assert [s["has_audio"] for s in out["sources"]] == [True, False]
    video = tmp_path / "wd" / "reel.mp4"
    assert video.exists() and (tmp_path / "wd" / "poster.jpg").exists()
    streams = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,codec_name", "-of", "json", str(video)], capture_output=True, text=True, check=True).stdout)["streams"]
    assert sorted(s["codec_type"] for s in streams) == ["audio", "video"]  # one sound track throughout, silence where a source has none
