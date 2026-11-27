"""FFmpeg/ffprobe helpers: probing, normalization for browser playback, frame and audio decoding."""
from __future__ import annotations

import json
import os
import shutil
import subprocess
from dataclasses import dataclass, asdict
from fractions import Fraction
from typing import Iterator

import numpy as np

FFMPEG = os.environ.get("FFMPEG") or shutil.which("ffmpeg") or "ffmpeg"
FFPROBE = os.environ.get("FFPROBE") or shutil.which("ffprobe") or "ffprobe"

MAX_LONG_SIDE = int(os.environ.get("PLAYBACK_MAX_LONG_SIDE", "1280"))
PLAYBACK_FPS = 30


class MediaError(Exception):
    """A user-facing, non-retryable media problem (unsupported or corrupt file)."""


@dataclass
class ProbeInfo:
    duration: float
    width: int  # display width after rotation
    height: int
    coded_width: int
    coded_height: int
    rotation: int
    avg_fps: float
    r_fps: float
    vfr: bool
    video_codec: str
    pix_fmt: str
    has_audio: bool
    audio_codec: str | None
    start_time: float
    container: str
    frame_count: int | None

    def to_dict(self) -> dict:
        return asdict(self)


def _frac(s: str | None) -> float:
    try:
        f = Fraction(s or "0")
        return float(f) if f.denominator else 0.0
    except (ValueError, ZeroDivisionError):
        return 0.0


def probe(path: str) -> ProbeInfo:
    r = subprocess.run([FFPROBE, "-v", "error", "-print_format", "json", "-show_format", "-show_streams", path],
                       capture_output=True, text=True)
    if r.returncode != 0:
        raise MediaError(f"ffprobe failed: {r.stderr.strip()[:300]}")
    info = json.loads(r.stdout or "{}")
    streams = info.get("streams", [])
    v = next((s for s in streams if s.get("codec_type") == "video" and not s.get("disposition", {}).get("attached_pic")), None)
    if v is None:
        raise MediaError("no video stream")
    a = next((s for s in streams if s.get("codec_type") == "audio"), None)
    rot = 0
    for sd in v.get("side_data_list", []) or []:
        if "rotation" in sd:
            rot = int(round(float(sd["rotation"])))
    if "rotate" in (v.get("tags") or {}):
        rot = int(v["tags"]["rotate"])
    rot = (-rot) % 360  # side-data rotation is counter-clockwise; normalise to clockwise display rotation
    cw, ch = int(v.get("width", 0)), int(v.get("height", 0))
    w, h = (ch, cw) if rot in (90, 270) else (cw, ch)
    fmt = info.get("format", {})
    dur = float(fmt.get("duration") or v.get("duration") or 0)
    avg, rf = _frac(v.get("avg_frame_rate")), _frac(v.get("r_frame_rate"))
    vfr = bool(avg and rf and abs(avg - rf) / rf > 0.01)
    nb = v.get("nb_frames")
    if dur <= 0 or w <= 0 or h <= 0:
        raise MediaError("could not determine video duration or size")
    return ProbeInfo(duration=dur, width=w, height=h, coded_width=cw, coded_height=ch, rotation=rot,
                     avg_fps=avg, r_fps=rf, vfr=vfr, video_codec=v.get("codec_name", ""),
                     pix_fmt=v.get("pix_fmt", ""), has_audio=a is not None,
                     audio_codec=a.get("codec_name") if a else None,
                     start_time=float(v.get("start_time") or fmt.get("start_time") or 0),
                     container=fmt.get("format_name", ""), frame_count=int(nb) if nb and nb.isdigit() else None)


def frame_timestamps(path: str) -> list[float]:
    """Presentation timestamps of every decoded video frame (seconds, source timeline)."""
    r = subprocess.run([FFPROBE, "-v", "error", "-select_streams", "v:0", "-show_entries", "frame=pts_time",
                        "-of", "csv=p=0", path], capture_output=True, text=True)
    out = []
    for line in r.stdout.splitlines():
        line = line.strip().strip(",")
        if line and line != "N/A":
            try:
                out.append(float(line))
            except ValueError:
                pass
    return out


def playback_size(info: ProbeInfo) -> tuple[int, int]:
    w, h = info.width, info.height
    s = min(1.0, MAX_LONG_SIDE / max(w, h))
    return int(round(w * s / 2) * 2), int(round(h * s / 2) * 2)


def normalize(src: str, dst: str, info: ProbeInfo) -> None:
    """Write a browser-friendly H.264/AAC MP4: rotation applied, constant 30 fps, faststart.

    The output timeline starts at 0 and equals (source pts - source start). Constant frame rate
    makes frame index <-> time exact for analysis and seeking (t = i / 30).
    """
    w, h = playback_size(info)
    vf = f"scale={w}:{h}:flags=bicubic,fps={PLAYBACK_FPS},format=yuv420p"
    cmd = [FFMPEG, "-v", "error", "-y", "-i", src, "-map", "0:v:0", "-map", "0:a:0?", "-vf", vf,
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-profile:v", "high", "-level", "4.1",
           "-g", str(PLAYBACK_FPS), "-movflags", "+faststart", "-c:a", "aac", "-b:a", "96k", "-ac", "1",
           "-map_metadata", "-1", dst]
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        raise MediaError(f"ffmpeg normalize failed: {r.stderr.strip()[-400:]}")


def iter_frames(path: str, width: int, height: int, fps: float | None = None,
                start: float = 0.0, end: float | None = None) -> Iterator[tuple[float, np.ndarray]]:
    """Decode BGR frames of a (normalized, CFR) file. Yields (t, frame)."""
    vf = [] if fps is None else [f"fps={fps}"]
    cmd = [FFMPEG, "-v", "error"]
    if start > 0:
        cmd += ["-ss", f"{start:.3f}"]
    cmd += ["-i", path]
    if end is not None:
        cmd += ["-t", f"{max(0.0, end - start):.3f}"]
    if vf:
        cmd += ["-vf", ",".join(vf)]
    cmd += ["-f", "rawvideo", "-pix_fmt", "bgr24", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    step = 1.0 / (fps or PLAYBACK_FPS)
    n = width * height * 3
    i = 0
    try:
        while True:
            buf = p.stdout.read(n)
            if len(buf) < n:
                break
            yield start + i * step, np.frombuffer(buf, np.uint8).reshape(height, width, 3)
            i += 1
    finally:
        p.stdout.close()
        p.kill()
        p.wait()


def read_audio(path: str, sr: int = 16000) -> np.ndarray:
    r = subprocess.run([FFMPEG, "-v", "error", "-i", path, "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"],
                       capture_output=True)
    if r.returncode != 0 or not r.stdout:
        return np.zeros(0, np.float32)
    return np.frombuffer(r.stdout, np.int16).astype(np.float32) / 32768.0


def write_jpeg(path: str, frame: np.ndarray, quality: int = 82) -> None:
    import cv2
    cv2.imwrite(path, frame, [cv2.IMWRITE_JPEG_QUALITY, quality])
