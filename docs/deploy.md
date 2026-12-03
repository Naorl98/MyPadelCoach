# Setup and deployment

## Local development

Prerequisites: Node 22+, Python 3.12, FFmpeg on `PATH`.

```bash
# 1. media service
cd media-service
python -m venv .venv && . .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
python scripts/fetch_models.py                       # YOLOX-s weights (not committed)
SERVICE_SECRET=local-dev-service-secret uvicorn server:app --port 8090

# 2. web app + Worker (second terminal)
cd web
npm install
cp .dev.vars.example .dev.vars                       # set SERVICE_SECRET to the same value as above
npm run db:migrate:local
npm run dev                                          # http://127.0.0.1:5173
```

`npm run dev` builds the SPA with esbuild and serves it together with the Worker through
`wrangler dev` (local D1, R2 and Queues). Use `npm run dev:client` in a third terminal to rebuild
the SPA on change. Note: editing Worker code restarts the local runtime and drops messages in the
in-memory local queue; press "try again" on the video, or resubmit.

Tests:

```bash
cd web && npm test                 # engine, Gemini guard rails, Worker integration (real workerd)
cd media-service && pytest tests   # timing/VFR/rotation with synthetic FFmpeg sources, auth, export
```

End-to-end with a real file against any environment:

```bash
cd web
node scripts/e2e.mjs http://127.0.0.1:5173 /path/to/clip.mp4 bad --detach   # upload, then disconnect
node scripts/e2e.mjs http://127.0.0.1:5173 x bad --resume=<token printed above>
```

## Environments

| Environment | Worker | Data | Media service |
|---|---|---|---|
| local | `wrangler dev` | `.wrangler/state` on disk | `127.0.0.1:8090` |
| preview | add an `env.preview` block mirroring `env.production` with its own D1 database, bucket and queue names (`…-preview`) | separate resources | separate deployment + secret |
| production | `my-padel-coach` (`--env production`) | `my-padel-coach` D1, `my-padel-coach-media` R2, `my-padel-coach-jobs` queue | production URL |

Local and production are configured in `web/wrangler.jsonc`. Preview is **not** configured yet
because it needs the same paid resources as production (see blockers).

## Beta deployment — state on 29 Nov 2026

Live at **https://my-padel-coach.naorlad98.workers.dev** on the Workers Free plan. Set
`CLOUDFLARE_ACCOUNT_ID` to the Free account before running wrangler (two accounts are visible to the
login, and only one of them holds this project).

| Piece | State |
| --- | --- |
| Worker + web app | deployed; `/api/health` → `{"ok":true,"env":"production","storage":true}` |
| D1 `my-padel-coach` | created; `0001_init.sql` applied to an empty database (no earlier version had run) |
| R2 `my-padel-coach-media` | created and bound as `MEDIA` (R2 enabled on the account on 29 Nov) |
| Queues `my-padel-coach-jobs` and `-dlq` | created and bound; carried the test jobs |
| Cron sweeper | deployed (`*/5 * * * *`); recovered a job whose queue retries had run out |
| Secrets | `SERVICE_SECRET`, `URL_SIGNING_SECRET`, `GEMINI_API_KEY`, `MEDIA_SERVICE_URL_OVERRIDE` |
| `AUTO_CONFIRM_POINTS` | not set (off) |
| Media service | running on the development laptop behind a Cloudflare quick tunnel; reachable, rejects unsigned requests |

R2 has a free allowance (10 GB, 1 M writes, 10 M reads a month) and charges beyond it. Enabling it did
not change the Workers plan.

### Verified on the live site (29 Nov)

Test videos: a synthetic test pattern (no people) and a 10-second cut of a CC BY 3.0 padel news clip
from Wikimedia Commons ("Padel Nations Cup moet harten veroveren op Plein '44", RN7). Neither is
committed. No private footage was uploaded.

| Check | Result |
| --- | --- |
| Multipart upload to R2 | pass |
| Processing continues after the uploading client exits | pass (three jobs finished with no client connected) |
| Busy media service: job waits, cron sweeper re-dispatches it | pass |
| Player selection | pass (5 people tracked in the padel clip, 2 chosen) |
| First report waits for point confirmation | pass (`needsConfirmation`, point `unconfirmed`, no findings) |
| Saving corrected boundaries recomputes the report | pass (new revision, point source `user`) |
| Signed playback with range requests; unsigned request refused | pass (206 / 403) |
| Video with no players | pass after a fix: the picker now explains it and offers "upload another video" |
| Delete | pass (row gone, stored file gone) |
| **Coaching findings on a real rally** | **not verified live.** The padel clip is a hand-held news shot: the court could not be calibrated, so the confirmed point was skipped with a limitation and produced no findings. This needs an approved clip filmed from behind the court with a full rally. |

Speed on the laptop: about 6 minutes for a 12-second clip, one job at a time.

`node scripts/e2e.mjs BASE VIDEO open --detach` uploads and exits; `--resume=…` reconnects;
`--confirm=START-END` saves confirmed boundaries and waits for the recomputed report.

### Media service on the laptop

`media-service/scripts/start-beta.ps1` starts the service (port 8090, `media-service/.venv`) and a quick
tunnel, then stores the tunnel's address in the Worker secret `MEDIA_SERVICE_URL_OVERRIDE`. A scheduled
task ("MyPadelCoach media service (beta)") runs it at logon and every 10 minutes as a watchdog; `-Stop`
stops both.

* **Analysis depends on the laptop.** If it is off, asleep or offline, uploads still succeed and jobs
  wait; the cron sweeper re-dispatches a waiting or stalled job, up to the attempt limit, after which
  the job fails and the user can retry.
* A quick tunnel has no uptime guarantee and gets a new address on every start. Its address was found
  dead once while the process was still running; the script now checks the address from outside and
  restarts the tunnel. Re-publishing the address needs wrangler to still be logged in. A fixed address
  needs a domain on the Cloudflare account (named tunnel) or a real host.

### Manual court calibration (1 Dec 2026)

Migration `0002_manual_calibration.sql` is applied to the production D1
(`npx wrangler d1 migrations apply my-padel-coach --remote --env production`). The flow was verified on
the live site in a 390 px browser: calibration-failure card → "סימון המגרש" → 9 landmarks marked →
projected lines shown → saved → report recomputed. Results are in `docs/results.md`.

### Automatic flow (2 Dec 2026)

Worker version `a6a21108`. No migration. The media service must be restarted after a code change
(`start-beta.ps1` starts it when it is not running); it was reloaded while idle and the tunnel address
did not change. Live results are in `docs/results.md`.

### Automatic exchanges and two-tap player choice (3 Dec 2026)

Branch `feat/vibora-analysis`. Worker version `d133e045-c770-45ed-afaa-e7ed85c799e1`. No migration. The media
service on the laptop was stopped while idle and started again with `start-beta.ps1` at 09:39 local time, so it
runs the code of the same branch; the tunnel address did not change. `AUTO_CONFIRM_POINTS` and `ACCOUNT_DELETION`
are still unset in production. A live upload was run afterwards and removed; see `docs/results.md`.

Old videos keep their stored reports. A video analysed before this release has no player groups or timeline; its
report and picker render as before, and it gets the new analysis only when it is uploaded again.

The local development database on the laptop had been created from an older first migration (no
`points.play_json`, no `unconfirmed` status). It was patched by hand to match. Production already had both.

## What runs on the current account without any billing

Checked on 27 Nov 2026 against the Workers limits documentation and, read-only, against the Free
account (`wrangler` lists two accounts, so set `CLOUDFLARE_ACCOUNT_ID` or `account_id` first).
Nothing was created, enabled or deployed.

| Piece | On Workers Free today | Blocker |
| --- | --- | --- |
| Worker + static web app | Deployable (100,000 requests/day, static assets free) | — |
| D1 database | Available (the account already has D1 databases) | — |
| Cron sweeper (every 5 min) | Available (5 cron triggers per account) | — |
| Queues + dead-letter queue | In use by the beta | The free daily quota was not confirmed |
| R2 video storage | Enabled on 29 Nov; bucket bound (decision 1 taken) | — |
| Python media service | **Nowhere to run on Cloudflare**: Containers need Workers Paid. The beta runs it on a laptop through a tunnel | Decisions 2 and 3 |

This section was written before the beta; decision 1 has since been taken and the media service runs
on a laptop (see the beta section above). Decisions 2 and 3 remain open.

Three separate decisions:

1. **Turn on R2.** It has its own free allowance (10 GB stored, 1 million writes and 10 million
   reads a month, no egress charge) and does not need Workers Paid. Enabling it is a dashboard step
   on the billing side, and usage above the allowance is charged. With R2 on, the whole Worker side
   can be deployed on Workers Free.
2. **Workers Paid ($5/month minimum).** Not needed for correctness. It is needed for Cloudflare
   Containers, and it lifts the two Free limits most likely to bite: 10 ms of CPU per request and 50
   subrequests per request. Locally, analysing one 24-second point takes about 2.5 ms (24 ms on a
   cold start) and building the report under 2 ms, so short clips should fit; a full match with
   dozens of points in one queue batch has not been measured against either limit.
3. **Where the media service runs.** It needs outbound HTTPS and to be reachable from the Worker at
   `MEDIA_SERVICE_URL`. Options: (a) this laptop behind a Cloudflare Tunnel — no hosting cost, but
   jobs run only while the laptop is on, at 4–10 minutes per 30-second clip; (b) any container or VM
   host with 2+ GB of RAM; (c) Cloudflare Containers, which requires decision 2. The image has never
   been built (Docker is not running here), so (b) and (c) start with that.

The cheapest complete path is decision 1 plus option 3a: R2 inside its free allowance, Workers Free,
and the media service on the laptop through a tunnel.

## Production — one-time setup

Run from `web/`. Wrangler is used because the project has a Wrangler configuration file.

```bash
# Account prerequisites (dashboard): enable R2; upgrade to Workers Paid.
npx wrangler d1 create my-padel-coach                 # copy database_id into wrangler.jsonc (env.production)
npx wrangler r2 bucket create my-padel-coach-media
npx wrangler queues create my-padel-coach-jobs
npx wrangler queues create my-padel-coach-jobs-dlq
npm run db:migrate:production

openssl rand -hex 32 | npx wrangler secret put SERVICE_SECRET --env production
openssl rand -hex 32 | npx wrangler secret put URL_SIGNING_SECRET --env production
npx wrangler secret put GEMINI_API_KEY --env production    # optional; paste the key when prompted
npx wrangler secret put RESEND_API_KEY --env production    # sending-only Resend key for sign-in mail; sender is MAIL_FROM in wrangler.jsonc
```

Deploy the media service (any container host; image built from `media-service/Dockerfile`) with
`SERVICE_SECRET` set to the same value, then put its HTTPS URL in `MEDIA_SERVICE_URL` and the
Worker's public URL in `PUBLIC_BASE_URL` (both under `env.production.vars`), and:

```bash
npm run deploy
```

Sizing for the media service: 2+ vCPU, 2 GB RAM, disk ≥ 3× the largest upload; request timeout is
irrelevant (jobs run in the background and report by callback), but the instance must not be
scaled to zero while a job is running — on scale-to-zero platforms set a minimum of one instance
or use a job/VM product. Capacity is one job per instance by default (`MAX_CONCURRENT_JOBS`);
extra jobs wait in the queue.

## Production — verification checklist

Do not describe the system as operating autonomously until every line passes on the live URLs:

1. `curl https://<worker>/api/health` → `{"ok":true,"env":"production"}`
2. `curl https://<media-service>/healthz` → `{"ok":true,…}`
3. `node scripts/e2e.mjs https://<worker> <real clip> bad --detach`, close the terminal, wait,
   then `--resume=…` → report with findings; signed playback returns `206`; unsigned returns `403`.
4. Upload from an iPhone in Safari over mobile data; kill Safari mid-upload; reopen, choose the
   same file → upload resumes; kill Safari during processing → report is there on return.
5. Stop the media service during a job → within ~10 min the cron re-dispatches it (attempt 2).
6. Delete the video → R2 prefix `videos/<id>/` is empty (`wrangler r2 object list` or dashboard).
7. With `GEMINI_API_KEY` set: one report shows the "wording polished" note, and
   `wrangler tail --env production` shows `llm.polish` with `accepted > 0`; then set an invalid key
   and confirm the report still completes with built-in text and logs `llm.http_error`.

## Cost model (estimates — verify against current price pages before relying on them)

Measured on the development laptop (CPU only, no GPU): the 31 s sample clip took about 4–7 minutes
end to end at 10 Hz tracking, almost all of it person detection. That is roughly 8–13× real time.
Full matches are tracked at 5 Hz, so the *modelled* (not measured — no full-match sample was
available) figure is 4–7× real time: a 90-minute match ≈ 6–10 CPU-hours on comparable hardware.

| | 30 s clip | 90 min match |
|---|---|---|
| Media compute | ~5 CPU-minutes | ~6–10 CPU-hours (modelled) |
| Storage (source + playback + artifacts) | tens of MB | several GB while retained |
| Worker / D1 / Queue operations | a few hundred | a few thousand (one analysis message per point) |
| Gemini (optional) | a few hundred text tokens | same order (only top findings are sent) |

Compute dominates. Levers, in order of effect: a GPU instance (the detector is a standard ONNX
model), skipping detection between points (audio/motion gating), and a lower tracking rate.
