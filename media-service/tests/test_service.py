"""Media-service tests. All media is synthesised with ffmpeg test sources (no real footage)."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time

import numpy as np
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
os.environ["SERVICE_SECRET"] = "test-secret"

from padelcv import audio, media, segment  # noqa: E402
from padelcv.calibration import manual_calibrate  # noqa: E402
from padelcv.export import CHUNK_SECONDS, export_artifacts  # noqa: E402

FFMPEG = shutil.which("ffmpeg")
needs_ffmpeg = pytest.mark.skipif(FFMPEG is None, reason="ffmpeg not on PATH")


def synth(path: str, *args: str) -> str:
    r = subprocess.run([FFMPEG, "-v", "error", "-y", *args, path], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return path


# ---- timing ---------------------------------------------------------------------------------------

@needs_ffmpeg
def test_probe_and_normalize_cfr_mp4(tmp_path):
    src = synth(str(tmp_path / "a.mp4"), "-f", "lavfi", "-i", "testsrc=size=640x360:rate=25:duration=4",
                "-f", "lavfi", "-i", "sine=frequency=440:duration=4", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest")
    info = media.probe(src)
    assert (info.width, info.height, info.rotation) == (640, 360, 0)
    assert info.has_audio and not info.vfr
    assert abs(info.duration - 4.0) < 0.15
    dst = str(tmp_path / "playback.mp4")
    media.normalize(src, dst, info)
    out = media.probe(dst)
    assert abs(out.avg_fps - 30) < 0.01 and not out.vfr
    assert abs(out.duration - info.duration) < 0.12, "normalising must not stretch or trim the timeline"
    assert out.video_codec == "h264" and out.pix_fmt == "yuv420p"


@needs_ffmpeg
def test_variable_frame_rate_is_detected_and_mapped_to_a_constant_timeline(tmp_path):
    # two segments at different frame rates concatenated with passthrough timestamps -> VFR
    a = synth(str(tmp_path / "a.mp4"), "-f", "lavfi", "-i", "testsrc=size=320x240:rate=30:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p")
    b = synth(str(tmp_path / "b.mp4"), "-f", "lavfi", "-i", "testsrc=size=320x240:rate=12:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p")
    lst = tmp_path / "l.txt"
    lst.write_text(f"file '{a}'\nfile '{b}'\n".replace("\\", "/"))
    src = synth(str(tmp_path / "vfr.mp4"), "-f", "concat", "-safe", "0", "-i", str(lst), "-fps_mode", "passthrough", "-c:v", "libx264", "-pix_fmt", "yuv420p")
    info = media.probe(src)
    assert info.vfr, f"avg {info.avg_fps} vs r {info.r_fps}"
    dst = str(tmp_path / "playback.mp4")
    media.normalize(src, dst, info)
    out = media.probe(dst)
    assert not out.vfr and abs(out.avg_fps - 30) < 0.01
    assert abs(out.duration - info.duration) < 0.15
    # analysis frames carry timestamps on that same constant timeline
    ts = [t for t, _ in media.iter_frames(dst, out.width, out.height, fps=10)]
    assert abs(len(ts) - round(out.duration * 10)) <= 2
    assert all(abs(t - i / 10) < 1e-6 for i, t in enumerate(ts))


@needs_ffmpeg
def test_rotated_phone_mov_is_upright_after_normalize(tmp_path):
    raw = synth(str(tmp_path / "raw.mp4"), "-f", "lavfi", "-i", "testsrc=size=640x360:rate=30:duration=2", "-c:v", "libx264", "-pix_fmt", "yuv420p")
    src = synth(str(tmp_path / "phone.mov"), "-display_rotation", "90", "-i", raw, "-c", "copy")
    info = media.probe(src)
    assert info.rotation in (90, 270)
    assert (info.width, info.height) == (360, 640), "display size accounts for rotation"
    dst = str(tmp_path / "playback.mp4")
    media.normalize(src, dst, info)
    out = media.probe(dst)
    assert (out.width, out.height, out.rotation) == (360, 640, 0)
    frame = next(f for _, f in media.iter_frames(dst, out.width, out.height, fps=5))
    assert frame.shape == (640, 360, 3)


@needs_ffmpeg
def test_unreadable_and_audio_only_files_are_rejected(tmp_path):
    junk = tmp_path / "junk.mp4"
    junk.write_bytes(b"this is not a video" * 100)
    with pytest.raises(media.MediaError):
        media.probe(str(junk))
    snd = synth(str(tmp_path / "snd.mp4"), "-f", "lavfi", "-i", "sine=frequency=440:duration=1", "-c:a", "aac")
    with pytest.raises(media.MediaError):
        media.probe(snd)


def test_audio_onsets_match_known_click_times():
    sr = 16000
    rng = np.random.default_rng(0)
    x = rng.normal(0, 0.003, sr * 10).astype(np.float32)
    truth = [1.0, 2.5, 4.0, 6.2, 8.8]
    for t in truth:
        i = int(t * sr)
        x[i:i + 400] += np.hanning(400).astype(np.float32) * rng.normal(0, 0.5, 400).astype(np.float32)
    found = [o["t"] for o in audio.onsets(x, sr)]
    for t in truth:
        assert any(abs(f - t) < 0.1 for f in found), f"missed click at {t}: {found}"
    assert len(found) <= len(truth) + 2, f"too many false onsets: {found}"


def test_point_proposals_split_on_silence_and_stay_in_bounds():
    onsets = [{"t": t, "strength": 3.0} for t in [5, 6.5, 8, 9.5, 11, 30, 31.5, 33, 34.5]]
    pts = segment.propose_points(onsets, np.ones(600), 60.0)
    assert len(pts) == 2
    for p in pts:
        assert 0 <= p["start"] < p["end"] <= 60.0
    assert pts[0]["start"] <= 5 and pts[0]["end"] >= 11 and pts[0]["end"] <= pts[1]["start"]
    assert pts[1]["start"] <= 30 and pts[1]["end"] >= 34.5


def test_loud_rallies_are_separated_from_quieter_background_impacts():
    # two rallies of loud hits; between and after them the quieter impacts that never stop on a club recording
    loud = [1.0, 2.2, 3.1, 4.4, 5.2, 6.5, 7.3, 8.6, 9.4, 10.5, 11.8, 20.0, 21.1, 22.0, 23.2, 24.1]
    quiet = [13.5, 15.0, 16.4, 17.9, 26.5, 28.0, 29.3, 31.0, 33.0]
    onsets = sorted([{"t": t, "strength": 4.0} for t in loud] + [{"t": t, "strength": 2.4} for t in quiet], key=lambda o: o["t"])
    pts = segment.propose_points(onsets, np.ones(400), 36.0)
    assert [p["method"] for p in pts] == ["loudness", "loudness"] and all(p["confidence"] == "low" for p in pts)
    (a, b) = pts
    assert a["start"] <= 1.0 and 11.8 <= a["end"] <= 13.8
    assert 18.0 <= b["start"] <= 20.0 and 24.1 <= b["end"] <= 26.0
    # the same impacts with no loudness information fall back to the rhythm rule: one interval for everything
    flat = [{"t": o["t"], "strength": 0.0} for o in onsets]
    assert len(segment.propose_points(flat, np.ones(400), 36.0)) == 1


def test_no_sound_is_one_low_confidence_candidate_and_never_an_empty_list():
    pts = segment.propose_points([], np.ones(300), 30.0)
    assert len(pts) == 1 and pts[0]["confidence"] == "low" and pts[0]["start"] == 0.0


# ---- calibration ------------------------------------------------------------------------------------

def test_manual_calibration_round_trip():
    pairs = [{"image": [200, 400], "court": [0, 16.95]}, {"image": [700, 400], "court": [10, 16.95]},
             {"image": [330, 120], "court": [0, 3.05]}, {"image": [570, 120], "court": [10, 3.05]}]
    cal = manual_calibrate((900, 500), pairs)
    for p in pairs:
        got = cal.image_to_court(np.array([p["image"]], float))[0]
        assert np.allclose(got, p["court"], atol=0.02)
        assert np.allclose(cal.court_to_image(np.array([p["court"]], float))[0], p["image"], atol=0.5)
    mid = cal.image_to_court(cal.court_to_image(np.array([[5.0, 10.0]])))[0]
    assert np.allclose(mid, [5.0, 10.0], atol=0.02)


# ---- export -----------------------------------------------------------------------------------------

def test_export_chunks_rows_by_time_and_keeps_frames_out_of_the_header(tmp_path):
    wd = tmp_path / "job"
    wd.mkdir()
    (wd / "playback.mp4").write_bytes(b"x")
    dur = 150.0
    frames = [[round(i / 10, 2), 10, 20, 30, 80, 0.9, 5.0, 15.0, 4] for i in range(int(dur * 10))]
    data = {"schema_version": 1, "video": {"duration": dur, "width": 910, "height": 512, "fps": 30}, "sampling_hz": 10,
            "camera_segments": [], "calibrations": [], "keyframes": [], "audio": {"has_audio": False, "onsets": []}, "points": [], "quality": {},
            "tracks": [{"id": 7, "start": 0, "end": dur, "n": len(frames), "median_court": [5, 15], "on_court_frac": 1, "side": "near", "thumb": None, "frames": frames}]}
    (wd / "analysis_input.json").write_text(json.dumps(data))
    files = export_artifacts(str(wd))
    names = [f[0] for f in files]
    assert names[-1] == "input.json", "input.json is uploaded last: it marks the artifact set as complete"
    assert "playback.mp4" in names and "summary.json" in names
    header = json.loads((wd / "export" / "input.json").read_text())
    assert header["chunks"] == 3 and header["chunk_seconds"] == CHUNK_SECONDS
    assert "frames" not in header["tracks"][0]
    total = 0
    for c in range(3):
        rows = json.loads((wd / "export" / "chunks" / f"c{c:04d}.json").read_text())["7"]
        assert all(c * CHUNK_SECONDS <= r[0] < (c + 1) * CHUNK_SECONDS for r in rows)
        total += len(rows)
    assert total == len(frames), "no row lost or duplicated"
    summary = json.loads((wd / "export" / "summary.json").read_text())
    path = summary["tracks"][0]["path"]
    assert 140 <= len(path) <= 160 and all(len(p) == 5 for p in path), "about one overlay sample per second"


# ---- authenticated HTTP surface ---------------------------------------------------------------------

@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("WORK_DIR", str(tmp_path / "jobs"))
    import importlib

    import server
    importlib.reload(server)
    monkeypatch.setattr(server, "run_job", lambda spec: None)  # HTTP contract only; the pipeline is tested above
    from fastapi.testclient import TestClient
    with TestClient(server.app) as c:
        yield c, server


SPEC = {"job_id": "j_abc123", "lease": "l_1", "video_id": "v_1", "kind": "clip",
        "source_url": "http://127.0.0.1:1/s", "upload_url": "http://127.0.0.1:1/u/?sig=x", "callback_url": "http://127.0.0.1:1/cb"}


def test_signature_round_trip_and_rejections(client):
    _, server = client
    body = json.dumps(SPEC).encode()
    good = server.sign(body)
    assert server.verify(good, body)
    assert not server.verify(good, body + b" ")
    assert not server.verify(None, body) and not server.verify("garbage", body)
    assert not server.verify(server.sign(body, int(time.time()) - 3600), body), "old signatures cannot be replayed"
    ts = int(time.time())
    assert not server.verify(f"t={ts},v1={'0' * 64}", body)


def test_jobs_endpoint_requires_a_valid_signature_and_validates_input(client):
    c, server = client
    body = json.dumps(SPEC).encode()
    assert c.post("/v1/jobs", content=body).status_code == 401
    assert c.post("/v1/jobs", content=body, headers={"x-mpc-signature": "t=1,v1=" + "0" * 64}).status_code == 401
    assert c.post("/v1/jobs/j_abc123/cancel", content=b"{}").status_code == 401
    bad = json.dumps({**SPEC, "job_id": "../../etc"}).encode()
    assert c.post("/v1/jobs", content=bad, headers={"x-mpc-signature": server.sign(bad)}).status_code == 400
    missing = json.dumps({k: v for k, v in SPEC.items() if k != "lease"}).encode()
    assert c.post("/v1/jobs", content=missing, headers={"x-mpc-signature": server.sign(missing)}).status_code == 400
    assert c.get("/healthz").json()["ok"] is True


def test_capacity_duplicates_and_cancel(client):
    c, server = client
    post = lambda spec: c.post("/v1/jobs", content=json.dumps(spec).encode(), headers={"x-mpc-signature": server.sign(json.dumps(spec).encode())})  # noqa: E731
    assert post(SPEC).status_code == 202
    server.active[SPEC["job_id"]] = __import__("threading").Event()  # the stubbed run_job returned at once; keep it "running"
    assert os.path.exists(os.path.join(server.WORK_DIR, SPEC["job_id"], "job.json")), "persisted before acknowledging"
    dup = post(SPEC)
    assert dup.status_code == 202 and dup.json().get("duplicate") is True, "same job + same lease is acknowledged, not started twice"
    assert post({**SPEC, "job_id": "j_other"}).status_code == 429, "at capacity -> the Worker's queue retries later"
    cancel = c.post(f"/v1/jobs/{SPEC['job_id']}/cancel", content=b"{}", headers={"x-mpc-signature": server.sign(b"{}")})
    assert cancel.json() == {"ok": True, "was_active": True}
    assert server.active[SPEC["job_id"]].is_set()


def test_startup_resumes_unfinished_jobs_and_ignores_finished_ones(tmp_path, monkeypatch):
    work = tmp_path / "jobs"
    (work / "j_unfinished").mkdir(parents=True)
    (work / "j_unfinished" / "job.json").write_text(json.dumps({**SPEC, "job_id": "j_unfinished"}))
    (work / "j_failed_kept").mkdir()  # checkpoints kept after a retryable failure: no job.json, must not auto-run
    (work / "j_failed_kept" / "probe.done.json").write_text("{}")
    (work / "j_corrupt").mkdir()
    (work / "j_corrupt" / "job.json").write_text("{not json")
    monkeypatch.setenv("WORK_DIR", str(work))
    import importlib

    import server
    importlib.reload(server)
    started = []
    done = __import__("threading").Event()
    monkeypatch.setattr(server, "run_job", lambda spec: (started.append(spec["job_id"]), done.set()))
    from fastapi.testclient import TestClient
    with TestClient(server.app) as c:
        assert done.wait(5), "the unfinished job was not resumed on startup"
        assert started == ["j_unfinished"]
        assert c.get("/healthz").status_code == 200, "a corrupt job file does not prevent startup"


def test_startup_without_secret_rejects_everything(tmp_path, monkeypatch):
    monkeypatch.setenv("WORK_DIR", str(tmp_path / "jobs"))
    monkeypatch.setenv("SERVICE_SECRET", "")
    import importlib

    import server
    importlib.reload(server)
    from fastapi.testclient import TestClient
    body = json.dumps(SPEC).encode()
    with TestClient(server.app) as c:
        assert c.post("/v1/jobs", content=body, headers={"x-mpc-signature": server.sign(body)}).status_code == 401
    monkeypatch.setenv("SERVICE_SECRET", "test-secret")
    importlib.reload(server)


# ---- candidate points carry visual evidence; they are never confirmed by audio alone ----
def _track(tid, side, path, hz=10):
    """path: list of (t, x, y) knots, linearly interpolated; rows are [t, x1, y1, x2, y2, conf, X, Y, flags]."""
    rows = []
    t0, t1 = path[0][0], path[-1][0]
    for i in range(int((t1 - t0) * hz) + 1):
        t = t0 + i / hz
        for (ta, xa, ya), (tb, xb, yb) in zip(path, path[1:]):
            if ta <= t <= tb:
                k = (t - ta) / (tb - ta) if tb > ta else 0
                rows.append([round(t, 2), 0, 0, 10, 10, 0.9, xa + (xb - xa) * k, ya + (yb - ya) * k, 4])
                break
    return {"id": tid, "side": side, "on_court_frac": 1.0, "frames": rows}


def test_pause_with_impact_sounds_is_not_corroborated_as_play():
    from padelcv.segment import corroborate
    # one near player walks to the net and back (collecting a ball); everyone else stands; sounds come from elsewhere
    tracks = [_track(1, "near", [(0, 3, 17), (2, 3, 17), (7, 5, 12), (12, 5, 12), (18, 3, 17)]),
              _track(2, "near", [(0, 8, 17), (18, 8, 17)]),
              _track(3, "far", [(0, 3, 2), (18, 3, 2)]),
              _track(4, "far", [(0, 7, 2.5), (18, 7, 2.5)])]
    onsets = [{"t": t, "strength": 3} for t in (2, 3.5, 5, 8, 9.5, 11, 13, 15)]
    p = corroborate([{"start": 0.5, "end": 17, "impacts": 8, "confidence": "medium", "source": "auto"}], tracks, onsets)[0]
    assert p["play"]["status"] == "unverified" and p["play"]["reason"] == "one_sided_motion"
    assert (p["start"], p["end"]) == (0.5, 17), "evidence never changes boundaries"


def test_motion_on_both_sides_around_impacts_is_recorded_as_corroborated():
    from padelcv.segment import corroborate
    zig = lambda x, y, a: [(t, x + (a if t % 2 else -a), y) for t in range(0, 13)]
    tracks = [_track(1, "near", zig(3, 15, 1.5)), _track(2, "near", zig(7, 15, 1.5)),
              _track(3, "far", zig(3, 4, 1.5)), _track(4, "far", zig(7, 4, 1.5))]
    onsets = [{"t": t, "strength": 3} for t in (2, 3.5, 5, 6.5, 8, 9.5)]
    p = corroborate([{"start": 0.5, "end": 11.5, "source": "auto"}], tracks, onsets)[0]
    assert p["play"] == {"status": "corroborated", "reason": None, "impacts": 6, "both_sides": 6}


def test_without_court_positions_nothing_is_corroborated():
    from padelcv.segment import corroborate
    tr = _track(1, None, [(0, 3, 15), (10, 3, 15)])
    for r in tr["frames"]:
        r[6] = r[7] = None
        r[8] = 0
    p = corroborate([{"start": 0, "end": 10, "source": "auto"}], [tr], [{"t": t, "strength": 3} for t in (1, 2, 3, 4, 5)])[0]
    assert p["play"]["status"] == "unverified" and p["play"]["reason"] == "no_court_positions"


# ---- clips for community posts ----------------------------------------------------------------------
@needs_ffmpeg
def test_clip_contains_only_the_selected_range_and_no_metadata(tmp_path):
    from padelcv.clip import cut_clip
    from padelcv.media import MediaError
    # 8 s source whose audio is silent except a tone from 5 s on; location metadata as a phone would write it
    src = synth(str(tmp_path / "src.mp4"), "-f", "lavfi", "-i", "testsrc2=size=1920x1080:rate=30:duration=8",
                "-f", "lavfi", "-i", "sine=frequency=880:duration=8", "-af", "volume=enable='lt(t,5)':volume=0",
                "-metadata", "location=+32.0853+034.7818/", "-metadata", "title=private title",
                "-c:v", "libx264", "-g", "120", "-pix_fmt", "yuv420p", "-c:a", "aac", "-shortest")
    dst, poster = str(tmp_path / "clip.mp4"), str(tmp_path / "poster.jpg")
    info = cut_clip(src, dst, poster, 2.0, 4.5)
    assert abs(info["duration"] - 2.5) < 0.15, "the file itself is the selected range, not the whole video"
    assert max(info["width"], info["height"]) == 1280
    assert os.path.getsize(poster) > 0
    assert os.path.getsize(dst) < os.path.getsize(src)
    # with one keyframe every 4 s a stream copy would have started at 0 s: the tone at 5 s must not be in the clip
    from padelcv.media import read_audio
    assert float(np.abs(read_audio(dst)).max()) < 200, "nothing from outside the range is in the clip"
    meta = subprocess.run([shutil.which("ffprobe"), "-v", "error", "-show_entries", "format_tags", "-of", "json", dst], capture_output=True, text=True).stdout
    assert "32.0853" not in meta and "private title" not in meta
    # the length cap holds whatever range is requested
    assert cut_clip(src, dst, poster, 0.0, 8.0, max_seconds=3.0)["duration"] < 3.2
    with pytest.raises(MediaError):
        cut_clip(src, dst, poster, 20.0, 25.0)


def test_clips_endpoint_requires_a_signature_and_a_valid_range(client):
    c, server = client
    spec = {"clip_id": "p_abc", "token": "tok1", "source_url": "http://127.0.0.1:9/x", "upload_url": "http://127.0.0.1:9/u/?sig=1",
            "callback_url": "http://127.0.0.1:9/cb", "start": 1, "end": 3}
    body = json.dumps(spec).encode()
    assert c.post("/v1/clips", content=body).status_code == 401
    bad = json.dumps({**spec, "start": 5, "end": 3}).encode()
    assert c.post("/v1/clips", content=bad, headers={"x-mpc-signature": server.sign(bad)}).status_code == 400
    bad = json.dumps({**spec, "clip_id": "../x"}).encode()
    assert c.post("/v1/clips", content=bad, headers={"x-mpc-signature": server.sign(bad)}).status_code == 400
