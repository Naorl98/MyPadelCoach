"""Split the pipeline result into the artifacts the Worker stores in R2.

  input.json          header: everything except per-frame rows (small; read for every point analysis)
  chunks/cNNNN.json   per-frame track rows in CHUNK_SECONDS windows, so a point analysis in a 90 min
                      match reads only the chunks it overlaps instead of the whole match
  summary.json        what the browser needs for player selection and overlays (1 Hz paths, court lines)
  playback.mp4, poster.jpg, keyframes/*.jpg, thumbs/*.jpg
"""
from __future__ import annotations

import json
import os

from .calibration import Calibration

CHUNK_SECONDS = 60


def export_artifacts(workdir: str) -> list[tuple[str, str, str]]:
    """Returns [(relative name, local path, content type)]. Writes the JSON artifacts into workdir/export."""
    with open(os.path.join(workdir, "analysis_input.json")) as f:
        data = json.load(f)
    out_dir = os.path.join(workdir, "export")
    os.makedirs(os.path.join(out_dir, "chunks"), exist_ok=True)
    dur = data["video"]["duration"]
    n_chunks = max(1, int(dur // CHUNK_SECONDS) + 1)
    chunks: list[dict] = [dict() for _ in range(n_chunks)]
    header_tracks, summary_tracks = [], []
    for tr in data["tracks"]:
        path, last = [], -10.0
        for r in tr["frames"]:
            c = min(n_chunks - 1, int(r[0] // CHUNK_SECONDS))
            chunks[c].setdefault(str(tr["id"]), []).append(r)
            if r[0] - last >= 0.95:
                path.append([r[0], r[1], r[2], r[3], r[4]])
                last = r[0]
        meta = {k: v for k, v in tr.items() if k != "frames"}
        header_tracks.append(meta)
        summary_tracks.append({**{k: meta[k] for k in ("id", "start", "end", "n", "side", "on_court_frac", "thumb", "member") if k in meta}, "path": path})
    files: list[tuple[str, str, str]] = []

    def dump(rel: str, obj) -> None:
        p = os.path.join(out_dir, rel.replace("/", os.sep))
        with open(p, "w") as f:
            json.dump(obj, f, separators=(",", ":"))
        files.append((rel, p, "application/json"))

    for i, ch in enumerate(chunks):
        dump(f"chunks/c{i:04d}.json", ch)
    header = {k: v for k, v in data.items() if k != "tracks"}
    header.update({"tracks": header_tracks, "chunk_seconds": CHUNK_SECONDS, "chunks": n_chunks})
    court = []
    # court lines are drawn over the video; for a rebuilt (panned) view they are in the assembled picture's
    # coordinates, which slide under the video, so none are exported
    panned = (data.get("stabilization") or {}).get("mode") == "pan"
    for c in ([] if panned else data["calibrations"]):
        cal = c.get("calibration")
        if cal and cal.get("valid"):
            court.append({"start": c["start"], "end": c["end"], "lines": Calibration.from_dict(cal).court_polylines(24)})
    dump("summary.json", {"video": {k: data["video"][k] for k in ("duration", "width", "height")},
                          "keyframes": data["keyframes"], "tracks": summary_tracks, "court": court,
                          "players": data.get("players", []), "picker_t": data.get("picker_t")})
    for kf in data["keyframes"]:
        files.append((kf["file"], os.path.join(workdir, kf["file"].replace("/", os.sep)), "image/jpeg"))
    for tr in header_tracks:
        if tr.get("thumb"):
            files.append((tr["thumb"]["file"], os.path.join(workdir, tr["thumb"]["file"].replace("/", os.sep)), "image/jpeg"))
    if os.path.exists(os.path.join(workdir, "poster.jpg")):
        files.append(("poster.jpg", os.path.join(workdir, "poster.jpg"), "image/jpeg"))
    files.append(("playback.mp4", os.path.join(workdir, "playback.mp4"), "video/mp4"))
    # input.json last: its presence tells the Worker that every other artifact is already stored
    dump("input.json", header)
    return files
