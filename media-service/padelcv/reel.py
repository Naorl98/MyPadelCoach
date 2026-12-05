"""Player highlight reel: choose excerpts across several source videos and render one vertical 9:16 video.

What this module claims and what it does not:

* Where a source was analysed, its candidates come from the Worker (reliable exchanges with a little
  context, scored by whether the selected player was in view). They are used as given.
* Where a source was not analysed (uploaded just for the reel), candidates are found here from the sound
  of hits, or, in a silent file, from how much the picture moves. Both are marked ``uncertain``: nobody
  checked that this is play on the filmed court. Nothing is ever labelled as a winner or a stroke type.
* The whole frame is always kept: a wide or square picture is fitted inside the vertical frame over a
  blurred copy of itself, so the ball and the players are never cropped away.

Times are seconds on the source's own timeline, the same timeline ffmpeg seeks on with ``-ss``.
"""
from __future__ import annotations

import os
import shutil
import subprocess

import numpy as np

from .audio import onsets as audio_onsets
from .exchanges import find_exchanges, hit_levels
from .media import FFMPEG, MediaError, probe

W, H, FPS = 720, 1280, 30
CARD_S = 1.6
MIN_SEG, MAX_SEG = 2.5, 11.0  # one excerpt; a long rally keeps its end, which is where it is decided
BEFORE, AFTER = 1.5, 1.0
ANALYSE_MAX_S = 900.0
SILENT_PEAK = 10 ** (-60 / 20)
ASSETS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "assets")
VCODEC = ["-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-pix_fmt", "yuv420p", "-profile:v", "high", "-g", str(FPS), "-r", str(FPS)]
def _shaping() -> str:
    """drawtext reorders right-to-left text itself only in builds with fribidi; here the order is always ours."""
    try:
        r = subprocess.run([FFMPEG, "-hide_banner", "-h", "filter=drawtext"], capture_output=True, text=True, timeout=30)
        return ":text_shaping=0" if "text_shaping" in r.stdout else ""
    except Exception:  # noqa: BLE001
        return ""


ACODEC = ["-c:a", "aac", "-b:a", "128k", "-ar", "48000", "-ac", "2"]


def _run(cmd: list[str], cwd: str | None = None, timeout: int = 900) -> None:
    r = subprocess.run(cmd, capture_output=True, text=True, cwd=cwd, timeout=timeout)
    if r.returncode != 0:
        # never echo the command: source URLs carry a signature
        raise MediaError(f"ffmpeg reel step failed: {r.stderr.strip()[-300:]}")


# ---- candidates for a source nobody analysed -----------------------------------------------------------

def _audio(src: str, sr: int = 16000) -> np.ndarray:
    r = subprocess.run([FFMPEG, "-v", "error", "-t", f"{ANALYSE_MAX_S}", "-i", src, "-vn", "-ac", "1", "-ar", str(sr), "-f", "s16le", "-"],
                       capture_output=True, timeout=600)
    if r.returncode != 0 or not r.stdout:
        return np.zeros(0, np.float32)
    return np.frombuffer(r.stdout, np.int16).astype(np.float32) / 32768.0


def motion_curve(src: str, duration: float, hz: float = 4.0) -> np.ndarray:
    """Mean absolute change between consecutive small grey frames, one value per 1/hz second."""
    w, h = 96, 96
    cmd = [FFMPEG, "-v", "error", "-t", f"{min(duration, ANALYSE_MAX_S)}", "-i", src, "-an", "-vf", f"fps={hz},scale={w}:{h},format=gray", "-f", "rawvideo", "-"]
    p = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    prev, out = None, []
    try:
        while True:
            buf = p.stdout.read(w * h)
            if len(buf) < w * h:
                break
            f = np.frombuffer(buf, np.uint8).astype(np.float32)
            if prev is not None:
                out.append(float(np.abs(f - prev).mean()))
            prev = f
    finally:
        p.stdout.close()
        p.kill()
        p.wait()
    return np.asarray(out, np.float32)


def motion_candidates(curve: np.ndarray, duration: float, hz: float = 4.0, win_s: float = 7.0) -> list[dict]:
    """The busiest non-overlapping windows of a silent file. A cue, not a rally: always uncertain."""
    n = len(curve)
    k = int(win_s * hz)
    if n < int(MIN_SEG * hz) or float(curve.max(initial=0.0)) <= 0.0:
        return []
    if n <= k:
        return [{"start": 0.0, "end": round(duration, 2), "score": 0.3, "uncertain": True, "why": "motion"}]
    sm = np.convolve(curve, np.ones(k) / k, mode="valid")  # sm[i] covers [i, i + k)
    base = float(np.median(curve)) + 1e-6
    out: list[dict] = []
    taken = np.zeros(len(sm), bool)
    for i in np.argsort(-sm):
        if taken[i] or sm[i] < 1.15 * base:
            continue
        a, b = float(i) / hz, min(float(duration), float(i + k) / hz)
        out.append({"start": round(a, 2), "end": round(b, 2), "score": round(0.2 + 0.2 * min(1.0, float(sm[i]) / (3 * base)), 3), "uncertain": True, "why": "motion"})
        taken[max(0, i - k): i + k] = True
        if len(out) >= 6:
            break
    if not out:  # nothing stands out: the busiest window is still the best guess
        i = int(np.argmax(sm))
        out.append({"start": round(float(i) / hz, 2), "end": round(min(float(duration), float(i + k) / hz), 2), "score": 0.2, "uncertain": True, "why": "motion"})
    return out


def sound_candidates(x: np.ndarray, duration: float) -> list[dict]:
    """Runs of hits heard in the file. Whose court they come from was not checked, so each one is uncertain."""
    ons = hit_levels(x, audio_onsets(x))
    out = []
    for e in find_exchanges(ons, duration, [])["exchanges"]:
        solid = e["hits"] >= 3 and e["strong_hits"] >= 2
        a, b = max(0.0, e["start"] - BEFORE), min(duration, e["end"] + AFTER)
        if b - a >= MIN_SEG:
            out.append({"start": round(a, 2), "end": round(b, 2), "score": round((0.7 if solid else 0.35) + min(0.2, (e["end"] - e["start"]) / 60), 3),
                        "uncertain": True, "why": "sound" if solid else "sound_weak"})
    return out


def own_candidates(src: str, info) -> list[dict]:
    dur = info.duration
    if info.has_audio:
        x = _audio(src)
        if len(x) and float(np.abs(x).max()) >= SILENT_PEAK:
            c = sound_candidates(x, min(dur, ANALYSE_MAX_S))
            if c:
                return c
    return motion_candidates(motion_curve(src, dur), min(dur, ANALYSE_MAX_S))


# ---- choosing --------------------------------------------------------------------------------------------

def _fit(c: dict) -> dict:
    """An excerpt of at most MAX_SEG seconds: a longer one keeps its end."""
    a, b = float(c["start"]), float(c["end"])
    if b - a > MAX_SEG:
        a = b - MAX_SEG
    return {**c, "start": round(a, 2), "end": round(b, 2)}


def plan(sources: list[dict], target: tuple[float, float] = (30.0, 45.0)) -> list[dict]:
    """Pick excerpts for the reel. ``sources``: [{"id", "duration", "candidates": [{start, end, score, uncertain, why}]}].

    Variety first: the best excerpt of every source, then second-best ones, until the target length is
    reached. No two excerpts of a source overlap. The strongest excerpt opens the reel; the rest follow in
    the order of the sources and of time, so the reel reads as a sequence and not as a shuffle.
    """
    lo, hi = target
    per = []
    for s in sources:
        dur = float(s.get("duration") or 0)
        cs = []
        for c in sorted(s.get("candidates") or [], key=lambda c: -float(c.get("score", 0))):
            c = _fit({**c, "start": max(0.0, float(c["start"])), "end": min(dur, float(c["end"])) if dur else float(c["end"])})
            if c["end"] - c["start"] >= MIN_SEG and all(min(c["end"], o["end"]) - max(c["start"], o["start"]) <= 0.2 for o in cs):
                cs.append({**c, "source": s["id"]})
        per.append(cs)
    picked: list[dict] = []
    total = 0.0
    rank = 0
    while total < lo and any(rank < len(cs) for cs in per):
        # one round takes at most one excerpt from each source, strongest sources first
        for cs in sorted((cs for cs in per if rank < len(cs)), key=lambda cs: -float(cs[rank].get("score", 0))):
            c = cs[rank]
            room = hi - total
            if room < MIN_SEG:
                break
            if c["end"] - c["start"] > room:
                c = {**c, "start": round(c["end"] - room, 2)}
            picked.append(c)
            total += c["end"] - c["start"]
        rank += 1
    if not picked:
        return []
    order = {s["id"]: i for i, s in enumerate(sources)}
    best = max(picked, key=lambda c: float(c.get("score", 0)))
    rest = sorted((c for c in picked if c is not best), key=lambda c: (order[c["source"]], c["start"]))
    return [{"source": c["source"], "start": c["start"], "end": c["end"], "uncertain": bool(c.get("uncertain")), "why": c.get("why", "")} for c in [best, *rest]]


# ---- rendering -----------------------------------------------------------------------------------------

def visual_order(text: str) -> str:
    """Hebrew for a renderer that draws characters left to right: runs are reordered, Hebrew runs reversed."""
    def rtl(ch: str) -> bool:
        return "֐" <= ch <= "׿" or "יִ" <= ch <= "ﭏ"
    if not any(rtl(ch) for ch in text):
        return text
    runs: list[tuple[bool, str]] = []
    for ch in text:
        kind = rtl(ch) if not ch.isspace() and (ch.isalnum() or rtl(ch)) else (runs[-1][0] if runs else True)
        if runs and runs[-1][0] == kind:
            runs[-1] = (kind, runs[-1][1] + ch)
        else:
            runs.append((kind, ch))
    return "".join(r[::-1] if is_rtl else r for is_rtl, r in reversed(runs))


def _card(wd: str, title: str, brand: str, dst: str) -> None:
    """Opening card: the mark, the player's display name, the brand. Silent."""
    for name in ("Heebo.ttf", "emblem.png"):
        shutil.copyfile(os.path.join(ASSETS, name), os.path.join(wd, name))
    title = " ".join((title or "").split())[:40] or brand
    with open(os.path.join(wd, "title.txt"), "w", encoding="utf-8") as f:
        f.write(visual_order(title))
    with open(os.path.join(wd, "brand.txt"), "w", encoding="utf-8") as f:
        f.write(brand)
    sh = _shaping()
    size = 84 if len(title) <= 14 else 64 if len(title) <= 22 else 46
    fc = (f"color=c=0x0A1F16:s={W}x{H}:r={FPS}:d={CARD_S}[bg];[1:v]scale=260:-1[em];[bg][em]overlay=(W-w)/2:330[b1];"
          f"[b1]drawtext=fontfile=Heebo.ttf:textfile=title.txt:fontsize={size}:fontcolor=0xF1F6EC:x=(w-text_w)/2:y=690{sh}[b2];"
          f"[b2]drawtext=fontfile=Heebo.ttf:textfile=brand.txt:fontsize=30:fontcolor=0xB8F53B:x=(w-text_w)/2:y=820{sh},"
          f"fade=t=in:st=0:d=0.25,fade=t=out:st={CARD_S - 0.25:.2f}:d=0.25,format=yuv420p[v]")
    _run([FFMPEG, "-v", "error", "-y", "-f", "lavfi", "-t", f"{CARD_S}", "-i", "anullsrc=r=48000:cl=stereo", "-loop", "1", "-t", f"{CARD_S}", "-i", "emblem.png",
          "-filter_complex", fc, "-map", "[v]", "-map", "0:a", "-t", f"{CARD_S}", *VCODEC, *ACODEC, "-f", "mpegts", dst], cwd=wd)


def _segment(src: str, info, start: float, end: float, mute: bool, dst: str, fade_in: bool, fade_out: bool) -> float:
    length = max(0.5, end - start)
    # fit the whole picture; what is left of the vertical frame shows a blurred, darkened copy
    near_vertical = info.width * H <= info.height * W * 1.12
    if near_vertical:
        v = f"[0:v]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H}"
    else:
        v = (f"[0:v]split=2[a][b];[a]scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},boxblur=20:2,eq=brightness=-0.22[bg];"
             f"[b]scale={W}:{H}:force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2")
    v += f",fps={FPS},setsar=1"
    if fade_in:
        v += ",fade=t=in:st=0:d=0.2"
    if fade_out:
        v += f",fade=t=out:st={max(0.0, length - 0.35):.2f}:d=0.35"
    v += ",format=yuv420p[v]"
    use_audio = info.has_audio and not mute
    if use_audio:
        # sources recorded at very different levels end up close to each other; short fades stop clicks at the cuts
        a = f"[0:a]aresample=48000,loudnorm=I=-18:TP=-2:LRA=11,afade=t=in:st=0:d=0.08,afade=t=out:st={max(0.0, length - 0.15):.2f}:d=0.15[a]"
        cmd = [FFMPEG, "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{length:.3f}", "-i", src, "-filter_complex", f"{v};{a}", "-map", "[v]", "-map", "[a]"]
    else:
        cmd = [FFMPEG, "-v", "error", "-y", "-ss", f"{start:.3f}", "-t", f"{length:.3f}", "-i", src, "-f", "lavfi", "-t", f"{length:.3f}", "-i", "anullsrc=r=48000:cl=stereo",
               "-filter_complex", v, "-map", "[v]", "-map", "1:a"]
    _run([*cmd, "-t", f"{length:.3f}", *VCODEC, *ACODEC, "-map_metadata", "-1", "-map_chapters", "-1", "-f", "mpegts", dst])
    got = probe(dst).duration
    if got <= 0.2:
        raise MediaError("an excerpt contains no video")
    return got


def render_reel(spec: dict, wd: str) -> dict:
    """Plan (unless the owner fixed the excerpts) and render. Returns what the Worker stores about the result."""
    wd = os.path.abspath(wd)
    os.makedirs(wd, exist_ok=True)
    max_seconds = float(spec.get("max_seconds", 60))
    infos: dict[str, object] = {}
    sources_out = []
    for s in spec["sources"]:
        info = probe(s["url"])
        if info.duration <= 0 or info.width <= 0:
            raise MediaError("a source has no video")
        infos[s["id"]] = info
        cands = list(s.get("candidates") or [])
        if not s.get("analysed") and spec.get("segments") is None:
            cands = own_candidates(s["url"], info)
        s["_cands"] = cands
        sources_out.append({"id": s["id"], "duration": round(info.duration, 2), "has_audio": bool(info.has_audio), "candidates": cands[:12]})
    if spec.get("segments") is not None:
        segs = [{"source": g["source"], "start": float(g["start"]), "end": float(g["end"]), "uncertain": False, "why": "chosen"} for g in spec["segments"] if g["source"] in infos]
    else:
        tgt = spec.get("target") or [30, 45]
        segs = plan([{"id": s["id"], "duration": infos[s["id"]].duration, "candidates": s["_cands"]} for s in spec["sources"]], (float(tgt[0]), float(tgt[1])))
        if not segs:
            # nothing could be told apart in any source: one plain excerpt from the middle of the first, for the owner to replace
            first = spec["sources"][0]
            d = infos[first["id"]].duration
            a = max(0.0, d / 2 - 4)
            segs = [{"source": first["id"], "start": round(a, 2), "end": round(min(d, a + 8), 2), "uncertain": True, "why": "fallback"}]
    urls = {s["id"]: s["url"] for s in spec["sources"]}
    parts = [os.path.join(wd, "card.ts")]
    _card(wd, spec.get("title", ""), spec.get("brand", ""), parts[0])
    total, kept = 0.0, []
    for i, g in enumerate(segs):
        info = infos[g["source"]]
        a = max(0.0, min(g["start"], info.duration - 0.5))
        b = min(g["end"], info.duration, a + (max_seconds - total))
        if b - a < 1.0:
            continue
        dst = os.path.join(wd, f"s{i:02d}.ts")
        total += _segment(urls[g["source"]], info, a, b, bool(spec.get("mute")), dst, fade_in=not kept, fade_out=i == len(segs) - 1)
        parts.append(dst)
        kept.append({**g, "start": round(a, 2), "end": round(b, 2)})
    if not kept:
        raise MediaError("no excerpt could be rendered")
    with open(os.path.join(wd, "list.txt"), "w", encoding="utf-8") as f:
        f.write("".join(f"file '{os.path.basename(p)}'\n" for p in parts))
    out, poster = os.path.join(wd, "reel.mp4"), os.path.join(wd, "poster.jpg")
    _run([FFMPEG, "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", "list.txt", "-c", "copy", "-bsf:a", "aac_adtstoasc", "-movflags", "+faststart", "-map_metadata", "-1", "reel.mp4"], cwd=wd)
    info = probe(out)
    if info.duration <= 0 or info.duration > max_seconds + CARD_S + 3:
        raise MediaError("the rendered reel has an unexpected length")
    at = CARD_S + min(1.2, (kept[0]["end"] - kept[0]["start"]) / 2)
    _run([FFMPEG, "-v", "error", "-y", "-ss", f"{at:.2f}", "-i", out, "-frames:v", "1", "-q:v", "3", poster])
    if not os.path.exists(poster):
        raise MediaError("could not make the poster frame")
    return {"duration": round(info.duration, 2), "width": info.width, "height": info.height, "segments": kept, "sources": sources_out}
