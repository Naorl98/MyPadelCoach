"""MyPadelCoach media service: authenticated HTTP wrapper around the ingest pipeline.

  POST /v1/jobs              (HMAC-signed by the Worker) accept a job -> 202; 429 when at capacity
  POST /v1/jobs/{id}/cancel  (HMAC-signed) stop a job
  POST /v1/clips             (HMAC-signed) cut one short clip for a community post
  POST /v1/reels             (HMAC-signed) choose excerpts and render a vertical highlight reel
  GET  /healthz

A job is persisted to WORK_DIR/{job_id}/job.json before it is acknowledged. On startup, unfinished
jobs are resumed from their last completed stage. The Worker's lease token is sent with every
callback; a 409 answer (cancelled, deleted, or re-dispatched elsewhere) makes the job stop.
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import os
import shutil
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse

from padelcv.clip import cut_clip
from padelcv.export import export_artifacts
from padelcv.media import MediaError
from padelcv.pipeline import Ingest, IngestOptions
from padelcv.reel import render_reel

SECRET = os.environ.get("SERVICE_SECRET", "")
WORK_DIR = os.environ.get("WORK_DIR", os.path.join(os.path.dirname(os.path.abspath(__file__)), "work", "jobs"))
MAX_JOBS = int(os.environ.get("MAX_CONCURRENT_JOBS", "1"))
MAX_SOURCE_BYTES = int(os.environ.get("MAX_SOURCE_BYTES", str(8 * 1024 ** 3)))

log = logging.getLogger("media-service")
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    resume_unfinished()
    yield


app = FastAPI(title="MyPadelCoach media service", docs_url=None, redoc_url=None, lifespan=lifespan)
pool = ThreadPoolExecutor(max_workers=MAX_JOBS)
lock = threading.Lock()
active: dict[str, threading.Event] = {}  # job id -> cancel flag


class Cancelled(Exception):
    pass


def sign(body: bytes, ts: int | None = None) -> str:
    ts = ts or int(time.time())
    mac = hmac.new(SECRET.encode(), f"{ts}.".encode() + body, hashlib.sha256).hexdigest()
    return f"t={ts},v1={mac}"


def verify(header: str | None, body: bytes, tolerance: int = 300) -> bool:
    if not SECRET or not header:
        return False
    try:
        parts = dict(p.split("=", 1) for p in header.split(","))
        ts = int(parts["t"])
    except (ValueError, KeyError):
        return False
    if abs(time.time() - ts) > tolerance:
        return False
    return hmac.compare_digest(sign(body, ts), header)


def _post(url: str, payload: dict, timeout: int = 30) -> int:
    body = json.dumps(payload).encode()
    req = urllib.request.Request(url, data=body, method="POST",
                                 headers={"content-type": "application/json", "x-mpc-signature": sign(body), "user-agent": "mpc-media/1"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status
    except urllib.error.HTTPError as e:
        return e.code


def _put_file(prefix_url: str, rel: str, path: str, ctype: str) -> None:
    base, _, query = prefix_url.partition("?")
    url = f"{base}{rel}?{query}"
    size = os.path.getsize(path)
    for attempt in range(4):
        try:
            with open(path, "rb") as f:
                req = urllib.request.Request(url, data=f, method="PUT",
                                             headers={"content-type": ctype, "content-length": str(size), "user-agent": "mpc-media/1"})
                with urllib.request.urlopen(req, timeout=600):
                    return
        except urllib.error.HTTPError as e:
            if e.code == 409:
                raise Cancelled() from e
            if e.code < 500 or attempt == 3:
                raise
        except (urllib.error.URLError, TimeoutError):
            if attempt == 3:
                raise
        time.sleep(2 ** attempt)


def _download(url: str, dst: str) -> None:
    if os.path.exists(dst):
        return
    req = urllib.request.Request(url, headers={"user-agent": "mpc-media/1"})
    tmp = dst + ".part"
    n = 0
    with urllib.request.urlopen(req, timeout=120) as r, open(tmp, "wb") as f:
        while True:
            buf = r.read(1024 * 1024)
            if not buf:
                break
            n += len(buf)
            if n > MAX_SOURCE_BYTES:
                raise MediaError("source file too large")
            f.write(buf)
    os.replace(tmp, dst)


def run_job(spec: dict) -> None:
    job_id, lease, cb = spec["job_id"], spec["lease"], spec["callback_url"]
    wd = os.path.join(WORK_DIR, job_id)
    cancel = active[job_id]
    last = {"t": 0.0}

    def progress(stage: str, frac: float, force: bool = False) -> None:
        if cancel.is_set():
            raise Cancelled()
        if not force and time.time() - last["t"] < 3:
            return
        last["t"] = time.time()
        try:
            if _post(f"{cb}/progress", {"lease": lease, "stage": stage, "progress": round(frac, 4)}, timeout=15) in (404, 409, 410):
                raise Cancelled()
        except (urllib.error.URLError, TimeoutError):
            pass  # a missed heartbeat is not fatal; the Worker sweeps jobs that stay silent

    keep = False
    try:
        progress("probe", 0.0, force=True)
        src = os.path.join(wd, "source")
        _download(spec["source_url"], src)
        ing = Ingest(wd, src, IngestOptions(kind=spec.get("kind", "clip")), progress)
        ing.run()
        files = export_artifacts(wd)
        for i, (rel, path, ctype) in enumerate(files):
            if cancel.is_set():
                raise Cancelled()
            _put_file(spec["upload_url"], rel, path, ctype)
            if i % 10 == 0:
                progress("assemble", 0.97 + 0.03 * i / len(files))
        timings = {s: json.load(open(os.path.join(wd, f"{s}.done.json"))).get("_timing") for s in ("probe", "normalize", "camera", "calibrate", "track", "audio")}
        code = _post(f"{cb}/complete", {"lease": lease, "result": {"timings": timings}}, timeout=60)
        if code >= 500:
            raise RuntimeError(f"complete callback failed ({code})")
        log.info("job %s completed (callback %s)", job_id, code)
    except Cancelled:
        log.info("job %s cancelled or superseded", job_id)
    except MediaError as e:
        log.warning("job %s rejected: %s", job_id, e)
        _safe_fail(cb, lease, str(e), retryable=False)
    except Exception as e:  # noqa: BLE001
        log.exception("job %s failed", job_id)
        keep = True  # keep checkpoints: a retry resumes from the last completed stage
        _safe_fail(cb, lease, f"{type(e).__name__}: {e}"[:300], retryable=True)
    finally:
        with lock:
            active.pop(job_id, None)
        if not keep:
            shutil.rmtree(wd, ignore_errors=True)
        else:
            try:
                os.remove(os.path.join(wd, "job.json"))  # the Worker decides whether to dispatch again
            except OSError:
                pass


def _safe_fail(cb: str, lease: str, error: str, retryable: bool) -> None:
    try:
        _post(f"{cb}/fail", {"lease": lease, "error": error, "retryable": retryable})
    except Exception:  # noqa: BLE001
        log.warning("could not report failure; the Worker sweeper will recover the job")


def submit(spec: dict) -> bool:
    with lock:
        if spec["job_id"] in active:
            return True  # duplicate delivery of a job that is already running here
        if len(active) >= MAX_JOBS:
            return False
        active[spec["job_id"]] = threading.Event()
    wd = os.path.join(WORK_DIR, spec["job_id"])
    os.makedirs(wd, exist_ok=True)
    with open(os.path.join(wd, "job.json"), "w") as f:
        json.dump(spec, f)
    pool.submit(run_job, spec)
    return True


def resume_unfinished() -> None:
    if not SECRET:
        log.error("SERVICE_SECRET is not set: all requests will be rejected")
    os.makedirs(WORK_DIR, exist_ok=True)
    for name in os.listdir(WORK_DIR):
        p = os.path.join(WORK_DIR, name, "job.json")
        if os.path.exists(p):
            try:
                with open(p) as f:
                    spec = json.load(f)
                log.info("resuming job %s after restart", spec["job_id"])
                submit(spec)
            except Exception:  # noqa: BLE001
                log.exception("could not resume %s", name)


@app.get("/healthz")
def healthz():
    return {"ok": True, "active": len(active), "capacity": MAX_JOBS}


@app.post("/v1/jobs")
async def create_job(request: Request):
    raw = await request.body()
    if not verify(request.headers.get("x-mpc-signature"), raw):
        raise HTTPException(401, "bad signature")
    spec = json.loads(raw)
    for k in ("job_id", "lease", "source_url", "upload_url", "callback_url"):
        if not isinstance(spec.get(k), str) or not spec[k]:
            raise HTTPException(400, f"missing {k}")
    if not spec["job_id"].replace("_", "").isalnum():
        raise HTTPException(400, "bad job id")
    with lock:
        cur = active.get(spec["job_id"])
    if cur is not None:
        # same job re-dispatched with a new lease: adopt the new lease by restarting from checkpoints
        old = os.path.join(WORK_DIR, spec["job_id"], "job.json")
        try:
            same = json.load(open(old)).get("lease") == spec["lease"]
        except OSError:
            same = False
        if same:
            return JSONResponse({"accepted": True, "duplicate": True}, status_code=202)
        return JSONResponse({"error": "previous run still stopping"}, status_code=429)
    if not submit(spec):
        return JSONResponse({"error": "at capacity"}, status_code=429)
    return JSONResponse({"accepted": True}, status_code=202)


# ---- clips for community posts ---------------------------------------------------------------------
# Short and cheap next to an analysis job, so they get their own single worker and never wait behind one.
clip_pool = ThreadPoolExecutor(max_workers=1)
active_clips: set[str] = set()
MAX_QUEUED_CLIPS = 4


def run_clip(spec: dict) -> None:
    key = f"{spec['clip_id']}:{spec['token']}"
    wd = os.path.join(os.path.dirname(WORK_DIR), "clips", f"{spec['clip_id']}-{spec['token']}")
    done = {"token": spec["token"], "ok": False}
    try:
        os.makedirs(wd, exist_ok=True)
        dst, poster = os.path.join(wd, "clip.mp4"), os.path.join(wd, "poster.jpg")
        # ffmpeg reads only the needed part of the source through HTTP range requests
        info = cut_clip(spec["source_url"], dst, poster, spec["start"], spec["end"], float(spec.get("max_seconds", 60)))
        _put_file(spec["upload_url"], "clip.mp4", dst, "video/mp4")
        _put_file(spec["upload_url"], "poster.jpg", poster, "image/jpeg")
        done.update(ok=True, **info)
        log.info("clip %s ready: %.1fs", spec["clip_id"], info["duration"])
    except Cancelled:
        log.info("clip %s superseded", spec["clip_id"])
        done = None
    except MediaError as e:
        log.warning("clip %s failed: %s", spec["clip_id"], e)
        done.update(error=str(e)[:200], retryable=False)
    except Exception as e:  # noqa: BLE001
        log.warning("clip %s failed: %s", spec["clip_id"], type(e).__name__)
        done.update(error="clip processing failed", retryable=True)
    finally:
        shutil.rmtree(wd, ignore_errors=True)  # nothing of a post's footage stays on this machine
        with lock:
            active_clips.discard(key)
    if done is not None:
        try:
            _post(spec["callback_url"], done)
        except Exception:  # noqa: BLE001
            log.warning("could not report clip %s; the Worker sweeper will retry it", spec["clip_id"])


@app.post("/v1/clips")
async def create_clip(request: Request):
    raw = await request.body()
    if not verify(request.headers.get("x-mpc-signature"), raw):
        raise HTTPException(401, "bad signature")
    spec = json.loads(raw)
    for k in ("clip_id", "token", "source_url", "upload_url", "callback_url"):
        if not isinstance(spec.get(k), str) or not spec[k]:
            raise HTTPException(400, f"missing {k}")
    if not spec["clip_id"].replace("_", "").isalnum() or not spec["token"].replace("_", "").replace("-", "").isalnum():
        raise HTTPException(400, "bad clip id")
    try:
        start, end = float(spec["start"]), float(spec["end"])
    except (KeyError, TypeError, ValueError):
        raise HTTPException(400, "bad range") from None
    if not (0 <= start < end):
        raise HTTPException(400, "bad range")
    key = f"{spec['clip_id']}:{spec['token']}"
    with lock:
        if key in active_clips:
            return JSONResponse({"accepted": True, "duplicate": True}, status_code=202)
        if len(active_clips) >= MAX_QUEUED_CLIPS:
            return JSONResponse({"error": "at capacity"}, status_code=429)
        active_clips.add(key)
    clip_pool.submit(run_clip, spec)
    return JSONResponse({"accepted": True}, status_code=202)


# ---- highlight reels ---------------------------------------------------------------------------------
# Longer than a clip (several sources, up to a minute of output), so reels have their own single worker and
# do not hold up feed clips.
reel_pool = ThreadPoolExecutor(max_workers=1)
active_reels: set[str] = set()
MAX_QUEUED_REELS = 3


def run_reel(spec: dict) -> None:
    key = f"{spec['reel_id']}:{spec['token']}"
    wd = os.path.join(os.path.dirname(WORK_DIR), "reels", f"{spec['reel_id']}-{spec['token']}")
    done = {"token": spec["token"], "ok": False}
    try:
        info = render_reel(spec, wd)
        _put_file(spec["upload_url"], "reel.mp4", os.path.join(wd, "reel.mp4"), "video/mp4")
        _put_file(spec["upload_url"], "poster.jpg", os.path.join(wd, "poster.jpg"), "image/jpeg")
        done.update(ok=True, **info)
        log.info("reel %s ready: %.1fs, %d excerpts", spec["reel_id"], info["duration"], len(info["segments"]))
    except Cancelled:
        log.info("reel %s superseded", spec["reel_id"])
        done = None
    except MediaError as e:
        log.warning("reel %s failed: %s", spec["reel_id"], e)
        done.update(error=str(e)[:200], retryable=False)
    except Exception as e:  # noqa: BLE001
        log.warning("reel %s failed: %s", spec["reel_id"], type(e).__name__)
        done.update(error="reel processing failed", retryable=True)
    finally:
        shutil.rmtree(wd, ignore_errors=True)  # no footage and no intermediate stays on this machine
        with lock:
            active_reels.discard(key)
    if done is not None:
        try:
            _post(spec["callback_url"], done)
        except Exception:  # noqa: BLE001
            log.warning("could not report reel %s; the Worker sweeper will retry it", spec["reel_id"])


@app.post("/v1/reels")
async def create_reel(request: Request):
    raw = await request.body()
    if not verify(request.headers.get("x-mpc-signature"), raw):
        raise HTTPException(401, "bad signature")
    spec = json.loads(raw)
    for k in ("reel_id", "token", "upload_url", "callback_url"):
        if not isinstance(spec.get(k), str) or not spec[k]:
            raise HTTPException(400, f"missing {k}")
    if not spec["reel_id"].replace("_", "").isalnum() or not spec["token"].replace("_", "").replace("-", "").isalnum():
        raise HTTPException(400, "bad reel id")
    srcs = spec.get("sources")
    if not isinstance(srcs, list) or not 1 <= len(srcs) <= 12 or any(not isinstance(s.get("id"), str) or not isinstance(s.get("url"), str) for s in srcs):
        raise HTTPException(400, "bad sources")
    key = f"{spec['reel_id']}:{spec['token']}"
    with lock:
        if key in active_reels:
            return JSONResponse({"accepted": True, "duplicate": True}, status_code=202)
        if len(active_reels) >= MAX_QUEUED_REELS:
            return JSONResponse({"error": "at capacity"}, status_code=429)
        active_reels.add(key)
    reel_pool.submit(run_reel, spec)
    return JSONResponse({"accepted": True}, status_code=202)


@app.post("/v1/jobs/{job_id}/cancel")
async def cancel_job(job_id: str, request: Request):
    raw = await request.body()
    if not verify(request.headers.get("x-mpc-signature"), raw):
        raise HTTPException(401, "bad signature")
    with lock:
        ev = active.get(job_id)
    if ev:
        ev.set()
    return {"ok": True, "was_active": ev is not None}
