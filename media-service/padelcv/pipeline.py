"""Ingest pipeline: source video -> normalized playback + structured, video-derived observations input.

Stages are checkpointed in the job work directory, so a restarted service resumes after the last
completed stage instead of starting over. Progress is reported through a callback with real stage
fractions (frame counts), never a fake timer.
"""
from __future__ import annotations

import json
import os
import time
from dataclasses import dataclass, replace
from typing import Callable

import cv2
import numpy as np

from . import SCHEMA_VERSION
from .audio import onsets as audio_onsets
from .calibration import Calibration, CalibrationError, auto_calibrate
from .camera import analyse as camera_analyse
from .modelfit import carry_over, model_calibrate, model_refine
from .detect import PersonDetector
from .media import PLAYBACK_FPS, MediaError, ProbeInfo, iter_frames, normalize, probe, read_audio, write_jpeg
from .exchanges import as_points, find_exchanges, hit_levels, silent_stretches
from .membership import assign_players, classify, picker_frame
from .stabilize import NotAPan, Pan, estimate as estimate_pan
from .track import Tracker, appearance, hist_sim, stitch

ProgressFn = Callable[[str, float], None]
SILENT_PEAK = 10 ** (-60 / 20)  # full scale = 1; quieter than -60 dB at its loudest sample is an empty track

STAGES = ["probe", "normalize", "camera", "stabilize", "calibrate", "track", "audio", "assemble"]
STAGE_WEIGHTS = {"probe": 0.02, "normalize": 0.12, "camera": 0.06, "stabilize": 0.05, "calibrate": 0.08, "track": 0.60,
                 "audio": 0.02, "assemble": 0.05}
MAX_STABILIZE_S = 15 * 60  # the pan check reads every frame; long recordings are fixed-camera match footage


@dataclass
class IngestOptions:
    kind: str = "clip"  # "clip" | "match"
    track_hz: float | None = None  # sampling rate for detection; default 10 (clip) / 5 (match)
    keyframe_every: float = 2.0
    max_duration: float = 3 * 3600

    @property
    def hz(self) -> float:
        if self.track_hz:
            return self.track_hz
        # Detection dominates run time and scales linearly with this rate. Operators can trade accuracy for
        # speed: on the wide sample clip 5 Hz reproduced the same three findings as 10 Hz with half the work.
        env = os.environ.get("CLIP_TRACK_HZ" if self.kind == "clip" else "MATCH_TRACK_HZ")
        if env:
            return min(15.0, max(2.0, float(env)))
        return 10.0 if self.kind == "clip" else 5.0


class Ingest:
    def __init__(self, workdir: str, source_path: str, opts: IngestOptions, progress: ProgressFn | None = None,
                 detector: PersonDetector | None = None):
        self.dir = workdir
        os.makedirs(os.path.join(workdir, "keyframes"), exist_ok=True)
        os.makedirs(os.path.join(workdir, "thumbs"), exist_ok=True)
        self.src = source_path
        self.opts = opts
        self._progress = progress or (lambda s, f: None)
        self._detector = detector
        self.timings: dict[str, float] = {}

    # ---- checkpoint helpers --------------------------------------------------------------------
    def _p(self, name: str) -> str:
        return os.path.join(self.dir, name)

    def _done(self, stage: str) -> bool:
        return os.path.exists(self._p(f"{stage}.done.json"))

    def _save(self, stage: str, data) -> None:
        tmp = self._p(f"{stage}.done.json.tmp")
        with open(tmp, "w") as f:
            json.dump(data, f)
        os.replace(tmp, self._p(f"{stage}.done.json"))

    def _load(self, stage: str):
        with open(self._p(f"{stage}.done.json")) as f:
            return json.load(f)

    def report(self, stage: str, frac: float) -> None:
        done = sum(STAGE_WEIGHTS[s] for s in STAGES[:STAGES.index(stage)])
        self._progress(stage, min(0.999, done + STAGE_WEIGHTS[stage] * max(0.0, min(1.0, frac))))

    # ---- stages --------------------------------------------------------------------------------
    def run(self) -> dict:
        for st in STAGES:
            if self._done(st):
                self.report(st, 1.0)
                continue
            t0 = time.time()
            self.report(st, 0.0)
            data = getattr(self, f"stage_{st}")()
            self.timings[st] = round(time.time() - t0, 2)
            data = {"_timing": self.timings[st], **(data or {})}
            self._save(st, data)
            self.report(st, 1.0)
        return self._load("assemble")

    def stage_probe(self):
        info = probe(self.src)
        if info.duration > self.opts.max_duration:
            raise MediaError(f"video too long ({info.duration:.0f}s)")
        return {"probe": info.to_dict()}

    def stage_normalize(self):
        info = ProbeInfo(**self._load("probe")["probe"])
        out = self._p("playback.mp4")
        normalize(self.src, out + ".tmp.mp4", info)
        os.replace(out + ".tmp.mp4", out)
        p = probe(out)
        return {"playback": {"width": p.width, "height": p.height, "duration": p.duration, "fps": PLAYBACK_FPS,
                             "has_audio": p.has_audio}}

    def _pb(self):
        return self._load("normalize")["playback"]

    def stage_camera(self):
        pb = self._pb()
        w, h, dur = pb["width"], pb["height"], pb["duration"]
        sw = 320
        sh = int(round(h * sw / w))
        samples, bgs = [], []
        n_exp = max(1, int(dur * 2))
        for i, (t, f) in enumerate(iter_frames(self._p("playback.mp4"), w, h, fps=2)):
            g = cv2.cvtColor(cv2.resize(f, (sw, sh), interpolation=cv2.INTER_AREA), cv2.COLOR_BGR2GRAY)
            samples.append((t, g))
            if i % 2 == 0:
                bgs.append((t, f.copy() if len(bgs) < 2000 else None))
            if i % 10 == 0:
                self.report("camera", i / n_exp)
        segs = camera_analyse(samples, w)
        # background (median) image per static segment, for calibration and the poster frame
        out_segs = []
        for k, s in enumerate(segs):
            frames = [f for t, f in bgs if f is not None and s.start <= t <= s.end]
            entry = s.to_dict()
            if s.static and len(frames) >= 3:
                sel = frames[:: max(1, len(frames) // 40)]
                bg = np.median(np.stack(sel), axis=0).astype(np.uint8)
                cv2.imwrite(self._p(f"bg_{k}.png"), bg)
                entry["bg"] = f"bg_{k}.png"
            out_segs.append(entry)
        if bgs and bgs[0][1] is not None:
            write_jpeg(self._p("poster.jpg"), bgs[min(len(bgs) - 1, 1)][1])
        return {"segments": out_segs}

    def stage_stabilize(self):
        """A crop window sliding over a fixed camera's picture is undone here; anything else is left as it is."""
        pb = self._pb()
        w, h, dur = pb["width"], pb["height"], pb["duration"]
        segs = self._load("camera")["segments"]
        steady = sum(s["end"] - s["start"] for s in segs if s["static"])
        if dur <= 0 or steady / dur >= 0.9:
            return {"pan": None, "reason": "steady picture"}
        if dur > MAX_STABILIZE_S:
            return {"pan": None, "reason": "too long to check"}
        try:
            pan, bg = estimate_pan(lambda: iter_frames(self._p("playback.mp4"), w, h, fps=PLAYBACK_FPS), PLAYBACK_FPS,
                                   int(dur * PLAYBACK_FPS), lambda f: self.report("stabilize", f))
        except NotAPan as e:
            return {"pan": None, "reason": str(e)}
        cv2.imwrite(self._p("bg_pan.png"), bg)
        return {"pan": pan.to_dict(), "bg": "bg_pan.png", "reason": None}

    def _pan(self) -> Pan | None:
        """The pan, once the court was calibrated on the assembled view. Without that it buys nothing."""
        d = self._load("calibrate") if self._done("calibrate") else {}
        if not d.get("stabilized"):
            return None
        return Pan.from_dict(self._load("stabilize")["pan"])

    @staticmethod
    def _stabilized(c, dur: float, bg: str) -> dict:
        seg = {"start": 0.0, "end": round(dur, 3), "static": True, "stabilized": True, "max_shift_px": 0.0,
               "max_scale_change": 0.0, "bg": bg}
        return {"stabilized": True, "segments": [seg],
                "calibrations": [{"segment": 0, "start": 0.0, "end": round(dur, 3), "calibration": c.to_dict(), "error": None}]}

    def stage_calibrate(self):
        segs = self._load("camera")["segments"]
        stab = self._load("stabilize")
        if stab.get("pan"):
            # the assembled view is one steady picture for the whole video
            dur = self._pb()["duration"]
            bg = cv2.imread(self._p(stab["bg"]))
            for name, fn in (("model", model_calibrate), ("outline", auto_calibrate)):
                try:
                    c = fn(bg)
                except Exception:  # noqa: BLE001 - no usable court in the assembled view: fall back to "moving"
                    continue
                if c.valid:
                    return self._stabilized(c, dur, stab["bg"])
            # The blind search assumes the optical axis near the middle of the picture. An assembled view can be an
            # off-centre piece of the camera's picture: start from the camera found on a steady part of the video.
            pan = Pan.from_dict(stab["pan"])
            for s in segs:
                if not s.get("bg"):
                    continue
                try:
                    part = cv2.imread(self._p(s["bg"]))
                    th = model_calibrate(part).check["theta"]
                    ox, oy = pan.at((s["start"] + s["end"]) / 2)
                    c = model_refine(bg, carry_over(np.array(th), (part.shape[1], part.shape[0]), (ox, oy), (bg.shape[1], bg.shape[0])))
                except Exception:  # noqa: BLE001 - this route is an extra; without it the segments are calibrated one by one
                    continue
                if c.valid:
                    c.notes.append("started from the camera found on a steady part of the video")
                    return self._stabilized(c, dur, stab["bg"])
        cals = []
        for k, s in enumerate(segs):
            if not s.get("bg"):
                cals.append({"segment": k, "start": s["start"], "end": s["end"], "calibration": None,
                             "error": "camera moving: no stable view to calibrate"})
                continue
            bg = cv2.imread(self._p(s["bg"]))
            # two independent methods; the first that passes its own validation is used. A result that fails
            # validation is kept (valid: false) so the reason can be shown, but it is never used for positions.
            best, errors = None, []
            for name, fn in (("model", model_calibrate), ("outline", auto_calibrate)):
                try:
                    c = fn(bg)
                except CalibrationError as e:
                    errors.append(f"{name}: {e}")
                    continue
                except Exception as e:  # noqa: BLE001 - a numerical failure in one method must not stop the other
                    errors.append(f"{name}: {type(e).__name__}")
                    continue
                if c.valid:
                    best = c
                    break
                errors.append(f"{name}: " + ("; ".join(c.notes) or f"reprojection error {c.reproj_err_px:.1f} px"))
                best = best or c
            cals.append({"segment": k, "start": s["start"], "end": s["end"], "calibration": best.to_dict() if best else None,
                         "error": None if best and best.valid else "; ".join(errors)})
            self.report("calibrate", (k + 1) / len(segs))
        return {"calibrations": cals}

    def stage_track(self):
        pb = self._pb()
        w, h, dur = pb["width"], pb["height"], pb["duration"]
        det = self._detector or PersonDetector()
        trk = Tracker()
        hz = self.opts.hz
        n_exp = max(1, int(dur * hz))
        raw: dict[int, list[dict]] = {}
        hists: dict[int, list] = {}
        keyframes = []
        next_kf = 0.0
        thumbs: dict[int, tuple[float, np.ndarray, list]] = {}
        pan = self._pan()
        far_roi = self._far_roi(*(pan.canvas if pan else (w, h)))
        i = -1
        for i, (t, f0) in enumerate(iter_frames(self._p("playback.mp4"), w, h, fps=hz)):
            if pan is None:
                f = f0
                dets = det.detect(f, far_band=0.4, far_roi=far_roi)
            else:
                # detect in the frame as filmed (full resolution), then carry the boxes to the assembled view,
                # where a player keeps their place while the window slides
                ox, oy = pan.at(t)
                roi = None
                if far_roi is not None:
                    r = (max(0, far_roi[0] - ox), max(0, far_roi[1] - oy), min(w, far_roi[2] - ox), min(h, far_roi[3] - oy))
                    roi = r if r[2] - r[0] >= 64 and r[3] - r[1] >= 48 else None
                dets = [replace(d, x1=d.x1 + ox, x2=d.x2 + ox, y1=d.y1 + oy, y2=d.y2 + oy)
                        for d in det.detect(f0, far_band=None, far_roi=roi)]
                f = pan.place(f0, t)
            for tid, d in trk.update(dets, f, t):
                box = [round(d.x1, 1), round(d.y1, 1), round(d.x2, 1), round(d.y2, 1)]
                raw.setdefault(tid, []).append({"t": round(t, 3), "box": box, "conf": round(d.conf, 3)})
                hgm = appearance(f, box)
                if hgm is not None:
                    hists.setdefault(tid, []).append(hgm)
                area = (box[2] - box[0]) * (box[3] - box[1])
                best = thumbs.get(tid)
                if d.conf > 0.5 and (best is None or area * d.conf > best[0]):
                    thumbs[tid] = (area * d.conf, self._crop(f, box), [t] + box)
            if t >= next_kf:
                name = f"keyframes/kf_{int(round(t * 1000)):08d}.jpg"
                write_jpeg(self._p(name), f0, 78)  # as filmed: boxes are exported in the video's own coordinates
                keyframes.append({"t": round(t, 3), "file": name})
                next_kf += self.opts.keyframe_every
            if i % 5 == 0:
                self.report("track", i / n_exp)
        mean_hist = {k: (np.mean(v, 0) if v else None) for k, v in hists.items()}
        raw = {k: v for k, v in raw.items() if len(v) >= 3}
        mapping = stitch(raw, mean_hist)
        merged: dict[int, list[dict]] = {}
        for k, pts in raw.items():
            merged.setdefault(mapping.get(k, k), []).extend(pts)
        for k in merged:
            merged[k].sort(key=lambda p: p["t"])
            # a merged chain can contain two detections at the same instant only if stitching was wrong: keep best
            dedup = {}
            for p in merged[k]:
                if p["t"] not in dedup or p["conf"] > dedup[p["t"]]["conf"]:
                    dedup[p["t"]] = p
            merged[k] = sorted(dedup.values(), key=lambda p: p["t"])
        thumb_files = {}
        for k, (_, img, meta) in thumbs.items():
            root = mapping.get(k, k)
            if root in merged and root not in thumb_files:
                name = f"thumbs/track_{root}.jpg"
                write_jpeg(self._p(name), img, 85)
                thumb_files[root] = {"file": name, "t": round(meta[0], 3), "box": meta[1:]}
        hist_out = {}
        for root in merged:
            members = [k for k, r in mapping.items() if r == root and mean_hist.get(k) is not None]
            if members:
                hist_out[str(root)] = np.mean([mean_hist[k] for k in members], 0).round(5).tolist()
        return {"hz": hz, "tracks": {str(k): v for k, v in merged.items()}, "raw_track_count": len(raw),
                "stitched": sum(1 for k, r in mapping.items() if k != r), "keyframes": keyframes,
                "thumbs": {str(k): v for k, v in thumb_files.items()}, "hists": hist_out,
                "frames_processed": i + 1}

    def _far_roi(self, w: int, h: int) -> tuple[int, int, int, int] | None:
        """Image region around the far half of the court (from calibration), for an upscaled second pass."""
        for c in self._load("calibrate")["calibrations"]:
            cal = c.get("calibration")
            if cal and cal.get("valid"):
                C = Calibration.from_dict(cal)
                p = C.court_to_image(np.array([[-0.5, -0.5], [10.5, -0.5], [-0.5, 6.0], [10.5, 6.0]]))  # far back half: smallest players
                x0, x1 = p[:, 0].min() - 0.03 * w, p[:, 0].max() + 0.03 * w
                y1 = p[:, 1].max() + 0.04 * h
                bw = x1 - x0
                # tall people at the far wall extend above it; keep the tile roughly square
                y0 = min(p[:, 1].min() - 0.12 * h, y1 - bw * 0.55)
                return (int(max(0, x0)), int(max(0, y0)), int(min(w, x1)), int(min(h, y1)))
        return None

    @staticmethod
    def _crop(f, box):
        x1, y1, x2, y2 = [int(round(v)) for v in box]
        H, W = f.shape[:2]
        pw, ph = int((x2 - x1) * 0.3), int((y2 - y1) * 0.15)
        c = f[max(0, y1 - ph):min(H, y2 + ph), max(0, x1 - pw):min(W, x2 + pw)]
        if c.size == 0:
            return f[:2, :2]
        s = 160 / max(c.shape[0], 1)
        return cv2.resize(c, (max(1, int(c.shape[1] * s)), 160), interpolation=cv2.INTER_CUBIC if s > 1 else cv2.INTER_AREA)

    def stage_audio(self):
        pb = self._pb()
        if not pb.get("has_audio"):
            return {"has_audio": False, "onsets": []}
        x = read_audio(self._p("playback.mp4"))
        # a sound track that holds nothing (some chat apps and exports keep an empty one) is no sound
        if not len(x) or float(np.abs(x).max()) < SILENT_PEAK:
            return {"has_audio": False, "silent_track": True, "onsets": []}
        return {"has_audio": True, "onsets": hit_levels(x, audio_onsets(x))}

    def stage_assemble(self):
        pb = self._pb()
        w, h, dur = pb["width"], pb["height"], pb["duration"]
        cam = self._load("calibrate").get("segments") or self._load("camera")["segments"]
        cals = self._load("calibrate")["calibrations"]
        pan = self._pan()
        trk = self._load("track")
        aud = self._load("audio")
        cal_objs = []
        for c in cals:
            cal = c.get("calibration")
            cal_objs.append((c["start"], c["end"], Calibration.from_dict(cal) if cal and cal.get("valid") else None))

        def cal_at(t):
            for s, e, C in cal_objs:
                if s - 0.26 <= t <= e + 0.26:
                    return C
            return None

        tracks_out = []
        for tid, pts in trk["tracks"].items():
            rows = []
            for p in pts:
                x1, y1, x2, y2 = p["box"]
                foot = ((x1 + x2) / 2, y2)  # in the view the court was calibrated in
                if pan is not None:
                    # exported boxes are in the coordinates of the video the user watches
                    ox, oy = pan.at(p["t"])
                    x1, x2, y1, y2 = round(x1 - ox, 1), round(x2 - ox, 1), round(y1 - oy, 1), round(y2 - oy, 1)
                cut = y2 >= h - 3
                edge = x1 <= 2 or x2 >= w - 3
                C = cal_at(p["t"])
                cx = cy = None
                if C is not None:
                    X, Y = C.image_to_court(np.array([foot]))[0]
                    in_view = Y <= C.visible_y_range[1] + 0.3
                    if -1.5 <= X <= 11.5 and -1.5 <= Y <= 21.5 and in_view:
                        cx, cy = round(float(X), 2), round(float(Y), 2)
                flags = (1 if cut else 0) | (2 if edge else 0) | (4 if cx is not None else 0)
                rows.append([p["t"], x1, y1, x2, y2, p["conf"], cx, cy, flags])
            ts = [r[0] for r in rows]
            court = [(r[6], r[7]) for r in rows if r[6] is not None]
            inside = [c for c in court if -0.5 <= c[0] <= 10.5 and -0.5 <= c[1] <= 20.5]
            med = np.median(np.array(court), 0).round(2).tolist() if court else None
            side = None
            if med is not None:
                side = "far" if med[1] < 10 else "near"
            entry = {"id": int(tid), "start": ts[0], "end": ts[-1], "n": len(rows),
                     "median_court": med, "on_court_frac": round(len(inside) / len(rows), 3),
                     "side": side, "thumb": trk["thumbs"].get(tid), "frames": rows}
            # is this one of the four people of the filmed court? Decided once, here; everything after uses it
            m = classify(entry, h) if any(C is not None for _, _, C in cal_objs) else {"member": None, "in_frac": 0.0, "reason": "no_court"}
            if m["reason"] == "foreground" and side is None:
                entry["side"] = "near"
            entry.update({"member": m["member"], "member_reason": m["reason"]})
            tracks_out.append(entry)
        tracks_out.sort(key=lambda t: (-t["n"]))
        # exchanges: sound nominates, players of the filmed court validate. People of other courts take no part.
        members = [t for t in tracks_out if t["member"]]
        players = assign_players(tracks_out)
        if aud["has_audio"]:
            found = find_exchanges(aud["onsets"], dur, members)
        else:
            follow = self._load("stabilize").get("pan") or {}
            # somebody whose feet are on the court for a moment only (a player at the edge of a ball-following
            # window) is still somebody of this court: enough to say a player was there when the window turned
            court_people = [t for t in tracks_out if t["member"] or t["member_reason"] == "short"]
            found = silent_stretches(follow.get("offsets") or [], follow.get("fps") or PLAYBACK_FPS, dur, members, w, court_people)
        points = as_points(found["exchanges"])
        static_time = sum(s["end"] - s["start"] for s in cam if s["static"])
        cal_time = sum(e - s for s, e, C in cal_objs if C is not None)
        quality = {
            "static_camera_frac": round(min(1.0, static_time / dur), 3) if dur else 0,
            "calibrated_frac": round(min(1.0, cal_time / dur), 3) if dur else 0,
            "camera_segments": len(cam),
            "raw_tracks": trk["raw_track_count"],
            "stitched_tracklets": trk["stitched"],
            "has_audio": aud["has_audio"],
            "stabilized_pan": pan is not None,
            "member_tracks": len(members),
            "outsider_tracks": sum(1 for t in tracks_out if t["member"] is False),
            "undecided_tracks": sum(1 for t in tracks_out if t["member"] is None),
            "players_found": len(players),
            "supported_exchanges": sum(1 for x in found["exchanges"] if x["state"] == "play"),
        }
        result = {
            "schema_version": SCHEMA_VERSION,
            "video": {"duration": dur, "width": w, "height": h, "fps": PLAYBACK_FPS,
                      "source": self._load("probe")["probe"]},
            "sampling_hz": trk["hz"],
            "camera_segments": cam,
            "calibrations": cals,
            "tracks": tracks_out,
            "appearance": trk["hists"],
            "keyframes": trk["keyframes"],
            "audio": {"has_audio": aud["has_audio"], "onsets": aud["onsets"]},
            "points": points,
            "exchanges": found["exchanges"],
            "timeline": found["timeline"],
            "featured": found["featured"],
            "players": players,
            "picker_t": picker_frame(tracks_out, players, dur, [(e["start"], e["end"]) for e in found["exchanges"] if e["state"] == "play"]),
            "quality": quality,
            "timings": {s: self._load(s).get("_timing") for s in STAGES[:-1]},
        }
        stab = self._load("stabilize")
        if pan is not None:
            # thumbnails were cut from the assembled view; their boxes go back to video coordinates too
            for tr in tracks_out:
                th = tr.get("thumb")
                if th and th.get("box"):
                    ox, oy = pan.at(th["t"])
                    b = th["box"]
                    tr["thumb"] = {**th, "box": [round(b[0] - ox, 1), round(b[1] - oy, 1), round(b[2] - ox, 1), round(b[3] - oy, 1)]}
            result["stabilization"] = {"mode": "pan", "canvas": list(pan.canvas), **pan.stats}
        elif stab.get("pan"):
            result["stabilization"] = {"mode": "none", "reason": "no court found in the assembled view"}
        elif stab.get("reason") not in (None, "steady picture"):
            result["stabilization"] = {"mode": "none", "reason": stab["reason"]}
        with open(self._p("analysis_input.json"), "w") as f:
            json.dump(result, f, separators=(",", ":"))
        return {"summary": {"tracks": len(tracks_out), "points": len(points), **quality}}


def match_identity(appearance: dict[str, list], ref: list, candidates: list[int]) -> list[tuple[int, float]]:
    """Rank candidate track ids by appearance similarity to a reference histogram (used across side changes)."""
    r = np.array(ref)
    out = [(c, hist_sim(r, np.array(appearance[str(c)]))) for c in candidates if str(c) in appearance]
    return sorted(out, key=lambda x: -x[1])
