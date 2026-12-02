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
   FFmpeg normalise → camera-motion segments → sliding-crop removal → court calibration → person detection + tracking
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

* **Session**: sign-in with e-mail and password; the address is verified with a short mailed code
  before any app screen or API opens (`docs/community.md`). The session is a random 256-bit token in
  an `HttpOnly; SameSite=Lax; Secure` cookie; only its SHA-256 is stored, and it is revocable
  server-side.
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
| `AUTO_CONFIRM_POINTS` | Worker variable, default off | lets the media service's visual check confirm points without a person. Unvalidated, and wrong in both directions on the sample clips (`docs/results.md`): leave off |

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

## Normal flow: upload, analyse, report

Nothing is asked of the user between upload and report. When processing ends the Worker analyses the
video straight away and builds a report. Selecting yourself is optional and asked once:

* **No player selected**: a *general report* about the two pairs. It contains only what does not depend
  on who is who: the depth gap between the two players of a pair, both on one half, both at the net
  (`buildPairSeries` takes the two on-court detections on each side of the net at every instant).
  Movements of an individual ("went up alone", "retreated") need a consistent identity and are not
  reported. Findings are labelled observations, carry no drill and say that no player was selected.
* **Player selected** (the "סימון עצמי" button): the personal report with recommendations and drills.
  Selecting bumps the analysis revision, so the general report can no longer be shown as current.

Every report has a "מה נמדד ומה חסר" block with four parts - court calibration, players and positions,
when play happened, ball and technique - each marked measured / partial / missing with the reason.
Manual court marking and point editing are fallbacks: marking is offered only for a static segment that
has no valid calibration, and confirmation is requested only when it would change the report (below).

## Automatic court calibration

`media-service/padelcv/modelfit.py` is tried first on the background image of each static camera
segment (the median of up to 40 frames, so players do not hide the floor); the older outline method
(`calibration.auto_calibrate`) is the second attempt. Nothing needs a corner or the full outline: the
near baseline and both near corners can be outside the frame, and the camera can sit off-centre.

* **Model**: a pinhole camera with one radial distortion term and a free optical-axis offset (court
  cameras often deliver a crop of the sensor): position, pan, tilt, roll, focal length, k1, offset.
  Exported as the floor homography + k1 that the rest of the system already uses.
* **Fit evidence**: the near service line and the centre service line (painted-line pixels), and the
  edge of the court surface (side walls and back walls, wherever they are in view). 40 000 random
  camera poses are scored, the best 12 are refined. Evidence must also be explained: surface-edge
  pixels have to lie on the projected outline, line pixels in the near half on a projected line.
* **Hold-out validation**: the far service line and the top of the net (0.88-0.92 m above the floor,
  so it also tests camera height and depth) are never shown to the fit. Afterwards their predicted
  positions are compared with the image. The calibration is valid only if at least one of them can be
  measured, and every measurable one agrees within 0.6 m (or 1.0 m and 3 px far from the camera, where
  a pixel is a third of a metre). A fit that ends on a search limit is rejected. A failed result is kept
  with `valid: false` and its reason, and is never used for positions.
* **Partial view**: `visible_y_range` records how far the floor is in view; a detection whose feet
  project beyond it gets no court position. A player outside the frame has no position at all.
* **Sliding crop of a fixed camera** (`media-service/padelcv/stabilize.py`, stage `stabilize`):
  court-camera services export a vertical "AI" version in which a crop window slides over the fixed
  camera's picture. When less than 90% of the video is steady, every frame-to-frame step is fitted
  as a similarity transform on tracked corners. The video is treated as a sliding crop only if scale
  stays within 0.4% and rotation within 0.15 degrees in 99% of the steps, most corners agree with the
  fit, sampled frames land within 1.5 px of where the chain of steps put them when matched against
  the assembled picture independently, and the frames match that picture. A fixed logo is found (it
  does not change in frame coordinates but disagrees with the scene) and left out. The frames are
  then placed on one canvas, which is the fixed camera's view again: the court is calibrated on it,
  people are detected in the frame as filmed and tracked in canvas coordinates. Exported boxes and
  keyframes stay in the coordinates of the video the user watches; only court positions come from
  the canvas. Manual court marking is refused on such a video (a frame is not the canvas). A player
  outside the crop at some moment has no position then, and the report says so.
* **Any other moving picture** (hand-held, physical pan, zoom): one of the checks above fails, the
  reason is stored, and the previous rule applies: calibration per static segment only, no position
  where the picture moves, automatic or manual.
* **Cost**: about 60 s of CPU per static segment.

## Manual court calibration (fallback)

When both automatic methods fail on a static camera segment, the report shows "סימון המגרש". The user
picks a frame and marks floor landmarks they can actually see (any of 13: the four corners and every
service-line / net-line intersection); nothing off-screen has to be guessed. Everything runs in the
browser and the Worker (`web/src/shared/court.ts`, `web/src/worker/calibration.ts`); no footage leaves
the app and Gemini is not involved.

* **Fit**: floor homography (normalised DLT) from the labelled correspondences, plus one radial
  distortion term when at least 7 landmarks are marked. Minimum 5 landmarks.
* **Rejected**: duplicates, points outside the frame, collinear or too-narrow selections, mirrored
  order, points behind the camera.
* **Accuracy check**: leave-one-out. Each landmark is predicted from a fit that did not use it; the
  marking is accepted only if every landmark lands within 0.6 m (or within marking precision in the
  image and never more than 1.0 m). The residual of the fitted points is shown but is never the proof.
  With too few points to hold any out, the marking is refused as unverifiable.
* **Preview**: the projected court lines are drawn over the frame before saving.
* **Scope**: a marking belongs to the static camera segment that contains the marked frame. It is
  refused on a moving segment (moving crop / camera), and never applied outside its segment.
  Positions are trusted only within the marked landmarks' depth range plus 3.5 m.
* **Recompute**: saved in `videos.calibration_json` (migration `0002`). Stored tracks in R2 are not
  modified; rows are re-projected when a point is analysed. Saving bumps the analysis revision, keeps
  the selected players and the confirmed point boundaries, and re-runs the report. A report is shown
  only if its revision equals the video's current revision, so a report for another player or an
  earlier calibration cannot be displayed.

## Active-play gate

Audio proposes candidate intervals; it does not establish that a point was played. Each point has a
`source` (`auto` or `user`) and optional `play_json` evidence from the media service. The engine
receives `confirmed` per point and returns status `unconfirmed` with no observations or findings
unless it is true. `confirmed` is true when the user set or accepted the boundaries (saving the point
editor sends `confirmed: true`, which turns the point into a `user` point and re-analyses it), or
when `AUTO_CONFIRM_POINTS=on` and the evidence says `corroborated`. Reports carry
`needsConfirmation` and count unconfirmed intervals separately from analysed ones.

**Where proposals come from.** `segment.propose_points` proposes intervals from the loudness of impact
sounds relative to the clip's own loudest moment (`loud_intervals`), and falls back to the older
impact-rhythm rule when the sound carries no loudness information. Every proposal has confidence
`low`. The rule was fitted on three annotated clips and not tested on any other, so it only decides
what is shown for review. The report page draws proposals hatched on the timeline and offers, per
proposal, accept / adjust / discard; one save sends the result (`PUT /points`: accepted intervals
with `confirmed: true`, discarded ones left out, undecided ones unchanged).

**Asking only when it matters.** For an unconfirmed interval the engine also computes what the
interval would yield *if* it were play and stores only the count (`PointAnalysis.potential`); the
would-be findings are discarded. The report asks for confirmation (`needsConfirmation`) only when that
count is above zero. Otherwise it says that confirming would add nothing and does not send the user to
the point editor.

**Automatic confirmation stays off.** `AUTO_CONFIRM_POINTS` remains disabled. `lab/rally_cues.py`
measures how well each cue separates play from not-play on the annotated clips; the results and the
reason the bar is not met are in `docs/results.md`.
