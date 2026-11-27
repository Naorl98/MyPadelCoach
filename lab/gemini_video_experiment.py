"""Direct video analysis with Gemini — the experiment defined in docs/gemini-video-experiment.md.

SENDS FOOTAGE TO GOOGLE. Run only for a clip whose owner approved that.

  python lab/gemini_video_experiment.py WORKDIR OUTDIR [--model M] [--runs 5] [--fps 2]

WORKDIR: pipeline work dir of the clip (playback.mp4, analysis_input.json).
The video goes inline in the request (no Files API upload, so nothing to delete afterwards),
audio stripped. The key is read from web/.dev.vars and never printed. Outputs stay in OUTDIR
(use a git-ignored directory such as lab/out/gemini).
"""
from __future__ import annotations

import argparse
import base64
import json
import os
import random
import subprocess
import time
import urllib.error
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ap = argparse.ArgumentParser()
ap.add_argument("workdir")
ap.add_argument("outdir")
ap.add_argument("--model", default="gemini-3.8-flash")
ap.add_argument("--runs", type=int, default=5)
ap.add_argument("--fps", type=float, default=2.0)
ap.add_argument("--roles", default='{"me":[2],"partner":[1,11],"opp1":[4],"opp2":[3]}')
a = ap.parse_args()
os.makedirs(a.outdir, exist_ok=True)

key = None
for line in open(os.path.join(ROOT, "web", ".dev.vars"), encoding="utf8"):
    if line.startswith("GEMINI_API_KEY="):
        key = line.split("=", 1)[1].strip()
assert key and not key.startswith("your-"), "GEMINI_API_KEY missing in web/.dev.vars"

video = os.path.join(a.outdir, "sent_noaudio.mp4")
subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", os.path.join(a.workdir, "playback.mp4"), "-an", "-c:v", "copy", video], check=True)
b64 = base64.b64encode(open(video, "rb").read()).decode()

BASE = """This is a padel doubles point filmed by a fixed camera behind one back wall.
The player I care about ("me") is on the near pair (closest to the camera): plain black shirt, starting on the left.
My partner is the other near player (striped shirt). The two opponents are on the far side of the net.

Report at most five observations about court positioning and pair coordination of me and my partner
(for example where we stand relative to the net, to each other, and to the opponents, and how that changes).
Report only what you can actually see. If something cannot be determined from this footage, do not state it;
put it in "what_is_unsure" instead.

Answer as a JSON array. Each item:
{"claim": string, "start_s": number, "end_s": number, "players": [string], "confidence": "low"|"medium"|"high", "what_is_unsure": string}
Times are seconds from the start of the video."""


def positions_text() -> str:
    inp = json.load(open(os.path.join(a.workdir, "analysis_input.json"), encoding="utf8"))
    roles = json.loads(a.roles)
    rows: dict[int, dict[str, tuple[float, float]]] = {}
    for role, ids in roles.items():
        for tr in inp["tracks"]:
            if tr["id"] not in ids:
                continue
            for f in tr["frames"]:
                t = f[0]
                if abs(t - round(t)) < 0.051 and (f[8] & 4) and f[6] is not None:
                    rows.setdefault(int(round(t)), {})[role] = (f[6], f[7])
    out = ["Measured court positions, once per second, from an automatic tracker (may contain errors).",
           "x = metres across the court (0 = left wall as seen from the camera, 10 = right wall).",
           "y = metres along the court (0 = far back wall, 10 = net, 20 = near back wall, behind which the camera stands).",
           "'-' = not measured at that second.", "t_s | me | partner | opponent1 | opponent2"]
    for t in sorted(rows):
        cell = lambda r: (f"x{rows[t][r][0]:.1f} y{rows[t][r][1]:.1f}" if r in rows[t] else "-")
        out.append(f"{t} | {cell('me')} | {cell('partner')} | {cell('opp1')} | {cell('opp2')}")
    return "\n".join(out)


PROMPTS = {"A": BASE, "B": BASE + "\n\n" + positions_text()}
open(os.path.join(a.outdir, "prompts.json"), "w", encoding="utf8").write(json.dumps(PROMPTS, ensure_ascii=False, indent=1))


def call(prompt: str) -> dict:
    body = json.dumps({
        "contents": [{"role": "user", "parts": [
            {"inline_data": {"mime_type": "video/mp4", "data": b64}, "video_metadata": {"fps": a.fps}},
            {"text": prompt}]}],
        "generationConfig": {"responseMimeType": "application/json"},
    }).encode()
    url = f"https://generativelanguage.googleapis.com/v1beta/models/{a.model}:generateContent"
    for attempt in range(6):
        req = urllib.request.Request(url, data=body, headers={"content-type": "application/json", "x-goog-api-key": key})
        t0 = time.time()
        try:
            with urllib.request.urlopen(req, timeout=180) as r:
                j = json.loads(r.read())
            text = "".join(p.get("text", "") for p in j.get("candidates", [{}])[0].get("content", {}).get("parts", []))
            return {"ok": True, "latency_s": round(time.time() - t0, 1), "usage": j.get("usageMetadata"), "text": text,
                    "model_version": j.get("modelVersion"), "attempts": attempt + 1}
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf8", "replace")[:300]
            print(f"  http {e.code} (attempt {attempt + 1})")
            if e.code not in (429, 500, 503):
                return {"ok": False, "status": e.code, "error": msg}
            time.sleep(20 * (attempt + 1))
        except Exception as e:  # timeout / network
            print(f"  {type(e).__name__} (attempt {attempt + 1})")
            time.sleep(20)
    return {"ok": False, "status": "gave_up"}


runs = []
for cond in ("A", "B"):
    for i in range(a.runs):
        print(f"condition {cond} run {i + 1}")
        r = call(PROMPTS[cond])
        runs.append({"condition": cond, "run": i + 1, **r})
        json.dump({"model": a.model, "fps": a.fps, "video_bytes": os.path.getsize(video), "date": time.strftime("%Y-%m-%d"), "runs": runs},
                  open(os.path.join(a.outdir, "runs.json"), "w", encoding="utf8"), ensure_ascii=False, indent=1)

# blind sheet: shuffled, condition hidden
random.seed(7)
order = list(range(len(runs)))
random.shuffle(order)
sheet, keymap = [], {}
for n, idx in enumerate(order):
    keymap[f"S{n + 1}"] = [runs[idx]["condition"], runs[idx]["run"]]
    sheet.append(f"===== S{n + 1} =====\n{runs[idx].get('text') or runs[idx]}")
open(os.path.join(a.outdir, "blind_sheet.txt"), "w", encoding="utf8").write("\n\n".join(sheet))
json.dump(keymap, open(os.path.join(a.outdir, "blind_key.json"), "w"))
print("done", sum(1 for r in runs if r["ok"]), "of", len(runs), "ok")
