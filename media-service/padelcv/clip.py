"""Cut one short clip for a community post.

The clip is re-encoded, not stream-copied: a copy would start at the previous keyframe and so
contain footage from before the chosen start. Container metadata (device, location, creation time)
is dropped, and the output is capped in length and size.
"""
from __future__ import annotations

import os
import subprocess

from .media import FFMPEG, MediaError, probe

MAX_SIDE = 1280


def cut_clip(src: str, dst: str, poster: str, start: float, end: float, max_seconds: float = 60.0) -> dict:
    """`src` is a local path or an http(s) URL that supports Range. Returns duration/width/height of the clip."""
    start = max(0.0, float(start))
    length = min(float(end) - start, float(max_seconds))
    if length <= 0:
        raise MediaError("empty clip range")
    vf = f"scale='if(gt(iw,ih),min({MAX_SIDE},iw),-2)':'if(gt(iw,ih),-2,min({MAX_SIDE},ih))',format=yuv420p"
    cmd = [FFMPEG, "-v", "error", "-y", "-ss", f"{start:.3f}", "-i", src, "-t", f"{length:.3f}",
           "-map", "0:v:0", "-map", "0:a:0?", "-vf", vf,
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "25", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "96k", "-ac", "2",
           "-map_metadata", "-1", "-map_chapters", "-1", "-movflags", "+faststart", dst]
    r = subprocess.run(cmd, capture_output=True, text=True, timeout=900)
    if r.returncode != 0 or not os.path.exists(dst) or os.path.getsize(dst) == 0:
        # never echo the command: the source URL carries a signature
        raise MediaError(f"ffmpeg clip failed: {r.stderr.strip()[-300:]}")
    info = probe(dst)
    if info.duration <= 0:
        raise MediaError("the selected range contains no video")
    if info.duration > max_seconds + 1.0:
        raise MediaError("clip longer than allowed")
    at = min(1.0, info.duration / 2)
    r = subprocess.run([FFMPEG, "-v", "error", "-y", "-ss", f"{at:.3f}", "-i", dst, "-frames:v", "1", "-q:v", "4", poster],
                       capture_output=True, text=True, timeout=120)
    if r.returncode != 0 or not os.path.exists(poster):
        raise MediaError("could not make the poster frame")
    return {"duration": round(info.duration, 3), "width": info.width, "height": info.height}
