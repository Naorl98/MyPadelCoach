# MyPadelCoach

Upload a padel clip or a full match, pick yourself and your partner, and get coaching feedback where
every finding links to the moment in the video that supports it. Hebrew, right-to-left, built for
iPhone Safari; English strings are complete (`?lang=en`).

**Status: beta live at https://my-padel-coach.naorlad98.workers.dev. Upload, processing, player selection,
point confirmation and report recomputation were verified on the live site with non-private test clips
(see `docs/deploy.md`). Coaching findings on a real rally have not been verified live, video analysis runs
only while the development laptop is on, and it is not ready to coach unattended.** On the one
wide sample clip, the first version coached a player who was collecting a ball between points. Tactical
findings are now issued only for points a person has confirmed as play. See `docs/results.md`.

## What it does

* Accepts MP4/MOV from a phone or a court camera (rotation and variable frame rate are normalised).
* Finds the court, tracks all four players, proposes candidate point boundaries from the sound of hits.
* Asks you to confirm when each point was actually played; nothing tactical is said about an
  unconfirmed interval.
* You tap yourself and your partner; feedback is written from your point of view.
* Findings are positional and pair-coordination observations it can actually measure — for example
  "you went to the net alone", "both of you were on the same half" — each with: what was seen
  (timestamped), what it may mean, another possible explanation, one thing to try, a drill, a
  confidence level and what evidence is missing.
* Full match: editable point timeline, per-point analysis, re-run of a single point, repeated
  patterns with denominators ("in 3 of 5 measured points"), up to three priorities with clips.

## What it deliberately does not do

It never states ball positions, shot types, who won the point, percentages or technique. The ball
could not be tracked reliably on the sample footage, so everything that would depend on it is
suppressed and listed under "what was not analysed" in each report. When the court cannot be
calibrated (moving or cropped camera), positional findings are suppressed too and the report says so.

## Layout

| Path | What |
|---|---|
| `web/` | Cloudflare Worker (API, queue consumer, cron) + React SPA + coaching engine (TypeScript) |
| `web/src/shared/coach/` | observations → findings → recommendations, schema validation, he/en text |
| `media-service/` | FFmpeg + computer-vision pipeline behind an authenticated HTTP API (Python, container) |
| `lab/` | the experiment scripts used on the sample clips |
| `docs/research.md` | rules, coaching principles, reference table, approach comparison, capability matrix |
| `docs/results.md` | what was measured on the two sample clips, including errors |
| `docs/architecture.md` | job flow, guarantees, security, privacy, Gemini disclosure |
| `docs/deploy.md` | local setup, production setup, live verification checklist, cost model |

Sample videos, derived frames and model weights are git-ignored. Tests use synthetic data only.

## Quick start

See `docs/deploy.md`. In short: start `media-service` (`uvicorn server:app --port 8090`), then in
`web/`: `npm install && cp .dev.vars.example .dev.vars && npm run db:migrate:local && npm run dev`.

## Secrets

`SERVICE_SECRET`, `URL_SIGNING_SECRET` and the optional `GEMINI_API_KEY` are server-side secrets
(`wrangler secret put … --env production`). `GEMINI_API_KEY` belongs to the Worker only — it is the
only component that calls Gemini — and enables wording polish of already-validated findings. Only
finding text is sent, never footage. Example files contain placeholders; never commit real values.

## What is and isn't verified

Verified locally:

* Both sample clips through the complete flow (upload → processing → player selection → report →
  click-to-play), with the client disconnected during processing.
* 47 web tests (court-marking geometry and its hold-out check; engine timing/schema/gating and the active-play gate, including a scripted re-creation of
  the wide clip's sequence; Gemini guard rails; Worker integration: upload-to-report with the confirmation
  step, permissions, duplicates, correction invalidation, cancel/retry, deletion) and 16 media-service
  tests (timing, VFR, rotation, auth, export, startup recovery, play evidence).

Known wrong or unproven:

* **Still no correct, actionable finding on a real rally.** With manual court calibration the red-court
  clip is now measured for all four players, but it holds about 6.5 s of live play and its correct
  report is empty (`docs/results.md`, "Red-court clip").
* **A confirmed play window that includes dead time produces false findings.** The proposed first window
  of the red-court clip (0–9.5 s) contained 8 s of walking after the point; confirmed unchanged it
  yielded "retreated from the net alone". The engine cannot tell play from a walk without the ball.

* **No clip with a real rally has been analysed.** The wide clip's only play is a serve and a short
  exchange with one near player out of frame; its correct report is empty.
* **Automatic detection of play is not validated**; the visual check failed on the one clip it was tried on.
* The confirmation screen was not exercised in a browser after this change (tests cover the API and engine).

Not verified — blocked:

* **Coaching findings on the live site.** The beta is deployed on Workers Free with R2 and the live flow
  was verified (`docs/deploy.md`), but no approved real-rally clip has been run through it.
* **Deployed media service.** The beta runs it on the development laptop through a tunnel. A real
  deployment needs a container host; Docker is not running on the development machine, so the image
  itself has not been built.
* **Cron recovery** and **real iPhone Safari** behaviour (only a 390 px desktop browser was used).
* **Full match on real footage** — no full-match sample was available; match logic is tested on
  synthetic multi-point data, and compute time for 90 minutes is modelled, not measured.
* **Live Gemini call** — needs the key set as a secret; all behaviour around the call is tested
  with a stub.

## Licences of bundled components

YOLOX-s weights and code path: Apache-2.0. ONNX Runtime: MIT. OpenCV: Apache-2.0. FFmpeg is invoked
as a separate program. Ultralytics YOLO was used in an early experiment only (`lab/`) and is not a
dependency of the service because of its AGPL licence.

Direct video analysis with Gemini is a separate, not-yet-run experiment: see
`docs/gemini-video-experiment.md`. No footage is sent to Google without explicit approval.
