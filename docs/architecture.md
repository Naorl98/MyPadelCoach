# Architecture, job flow and privacy

```
Browser (React SPA, Hebrew RTL)
   │  cookie session, same-origin API
   ▼
Cloudflare Worker  "my-padel-coach"            web/src/worker
   ├─ static assets (the SPA)
   ├─ D1      users, videos, upload_parts, jobs, points, reports, deleted_videos
   ├─ R2      videos/{id}/source, videos/{id}/out/*        (private bucket, no public access)
   ├─ Queue   ingest dispatch · per-point analysis · report build   (+ dead-letter queue)
   └─ Cron    every 5 min: recover stalled jobs / lost messages
   │  HMAC-signed job request            ▲ HMAC-signed callbacks (progress / complete / fail)
   ▼                                     │ signed, expiring source GET + artifact PUT URLs
Media service (container, independently deployed)          media-service/
   FFmpeg normalise → camera-motion segments → court calibration → person detection + tracking
   → audio onsets → point proposals → artifacts
```

## Why two deployables

Video decoding and detection need minutes of CPU and hundreds of MB of memory; a Worker cannot do
that. The Worker owns every piece of state and all authorisation; the media service is stateless
between jobs and can be redeployed, scaled or replaced without touching user data.

## Job lifecycle

1. **Upload** — `POST /api/videos` creates an R2 multipart upload. The browser PUTs 16 MiB parts to
   `/api/videos/:id/parts/:n` (streamed straight into R2; the Worker never buffers a part). Each
   stored part is recorded in D1, so after a dropped connection or closed tab the client asks
   `GET …/upload` and sends only the missing parts. `POST …/complete` is idempotent.
2. **Ingest** — a queue message hands the job to the media service with a fresh *lease token*.
   The service persists the job before acknowledging, reports progress every ~3 s (this is also the
   heartbeat), uploads artifacts, then calls `complete`. Nothing here depends on the browser.
3. **Identity** — the user taps themselves and their partner on a frame. Tracking fragments of the
   same person can be merged; people off court are ignored.
4. **Analysis** — one queue message per point runs the coaching engine in the Worker (it reads only
   the 60-second track chunks that overlap the point, so a 90-minute match and a 30-second clip cost
   the same per point). When every point has a result for the current revision, the report is built.
5. **Corrections** — changing identity or point boundaries increments `videos.analysis_rev`.
   Unchanged points keep their results; changed ones are re-analysed.

## Guarantees and where they are enforced

| Guarantee | Mechanism | Test |
|---|---|---|
| Work continues after the browser closes | queue + service + callbacks; no client in the loop | local run with a detached client (`results.md`) |
| Duplicate queue deliveries / repeated `complete` do nothing | optimistic `UPDATE … WHERE status = ? AND attempts = ?` claim; job state checks; points inserted only once | `duplicates` |
| A stale result never overwrites newer work | every analysis write is `… WHERE (SELECT analysis_rev …) = ?`; report upsert only if `rev >=` stored | `corrections` |
| A superseded / cancelled run cannot write | lease token must match on every callback; artifact PUT checks job state → `409` tells the service to stop | `cancel and retry`, `retryable failure` |
| Deleted data never reappears | tombstone row written first; checked by callbacks, artifact PUTs, queue consumers and media URLs; then R2 prefix and rows are purged | `deletion` |
| Retries are bounded | `max_attempts` = 3 per ingest job; queue `max_retries` = 8 then DLQ | `retryable failure` |
| Stalled runs recover | cron re-queues jobs with no heartbeat for 5 min, pending points and missing reports | code path only — cron does not fire under local dev (**unverified live**) |
| Per-user isolation | every row is fetched with `AND user_id = ?`; other users get `404` | `permissions` |

## Security

* **Session**: random 256-bit token in an `HttpOnly; SameSite=Lax; Secure` cookie; only its SHA-256
  is stored. This is a device-bound account: it gives per-user isolation without collecting an
  e-mail address. Clearing cookies loses access (listed as a limitation; add a sign-in method before
  a public launch).
* **CSRF**: mutations with a foreign `Origin` are rejected.
* **Media**: the bucket is private. Playback and image URLs are HMAC-signed, bound to one method
  and one path, and expire after 1 hour. Range requests are supported for iPhone Safari playback.
* **Service calls**: `X-MPC-Signature: t=<unix>,v1=<HMAC-SHA256(secret, t + "." + body)>`, 5-minute
  tolerance, constant-time compare, in both directions. Source/artifact URLs given to the service
  are signed and scoped to one video (and one job for uploads).
* **Logs**: structured events with ids only. Signed URLs, cookies and keys are never logged; the
  Gemini key is sent in a header, not in the URL.
* **Input limits**: MP4/MOV only, 8 GB maximum, exact part sizes enforced.

## Secrets

| Name | Where | Purpose |
|---|---|---|
| `SERVICE_SECRET` | Worker secret **and** media service env | signs Worker ⇄ service requests |
| `URL_SIGNING_SECRET` | Worker secret | signs media / source / artifact URLs |
| `GEMINI_API_KEY` | Worker secret only (optional) | wording polish of validated findings |
| `GEMINI_MODEL`, `GEMINI_FALLBACK_MODEL` | Worker variables (optional) | primary model, and one model tried once when the primary is overloaded |
| `AUTO_CONFIRM_POINTS` | Worker variable, default off | lets the media service's visual check confirm points without a person. Unvalidated: leave off |

All three are server-side. None is ever sent to the browser or stored in the repository;
`web/.dev.vars.example` and `media-service/.env.example` contain placeholders only.

## External AI provider (Gemini) — disclosure

The Worker is the only component that calls Gemini (`web/src/worker/llm.ts`), and only when
`GEMINI_API_KEY` is set and `LLM_POLISH` is not `off`.

* **What is sent**: for each finding, its already-written `title`, `interpretation` and `action`
  text, plus the language and level. Typically a few hundred words per report.
* **What is never sent**: video, frames, audio, thumbnails, track data, URLs, file names, video ids,
  user ids. A test asserts this on the outgoing request body.
* **What it may change**: wording only. A rewrite is discarded if any number is added, removed or
  changed, if a field is empty, or if its length is implausible. Timestamps, clips, confidence and
  evidence are not part of the request and cannot be altered.
* **Failure**: timeout (20 s), HTTP error, malformed output or rejected rewrite → the built-in
  text is used. Reports never wait on or fail because of the provider.
* **Shown to the user**: reports whose wording was polished carry a visible note.
* **Retention / training**: this depends on the Google account tier behind the key and must be
  confirmed by the key owner before enabling in production — Google's terms differ between the
  free tier and paid/billing-enabled projects regarding use of prompts for product improvement.
  Because only generic coaching sentences are sent, no user footage is exposed either way.
* **User uploads are not used for training** by this system: there is no training code path, and
  uploads are only read by the media service for the job that owns them.

## Data retention and deletion

* Stored per video: the original upload, a 720p-class playback copy, keyframe JPEGs, player
  thumbnails, track data and the report.
* Delete removes all of these from R2 and D1 immediately and leaves only a tombstone
  (video id + time) so that in-flight work cannot recreate it.
* The media service deletes its working directory when a job ends (kept only after a retryable
  failure, so the retry can resume from the last completed stage).
* No automatic expiry is implemented yet (limitation: add an R2 lifecycle rule or a cron purge).

## Active-play gate

Audio proposes candidate intervals; it does not establish that a point was played. Each point has a
`source` (`auto` or `user`) and optional `play_json` evidence from the media service. The engine
receives `confirmed` per point and returns status `unconfirmed` with no observations or findings
unless it is true. `confirmed` is true when the user set or accepted the boundaries (saving the point
editor sends `confirmed: true`, which turns the point into a `user` point and re-analyses it), or
when `AUTO_CONFIRM_POINTS=on` and the evidence says `corroborated`. Reports carry
`needsConfirmation` and count unconfirmed intervals separately from analysed ones.
