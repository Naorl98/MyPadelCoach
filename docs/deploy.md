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

## Beta deployment — state on 28 Nov 2026

Live at **https://my-padel-coach.naorlad98.workers.dev** on the Workers Free plan. Set
`CLOUDFLARE_ACCOUNT_ID` to the Free account before running wrangler (two accounts are visible to the
login).

| Piece | State |
| --- | --- |
| Worker + web app | deployed; `/api/health` → `{"ok":true,"env":"production","storage":false}` |
| D1 `my-padel-coach` | created; `0001_init.sql` applied to an empty database (no earlier version had run) |
| Queues `my-padel-coach-jobs` and `-dlq` | created and bound; not yet exercised by a job |
| Cron sweeper | deployed (`*/5 * * * *`) |
| Secrets | `SERVICE_SECRET`, `URL_SIGNING_SECRET`, `GEMINI_API_KEY`, `MEDIA_SERVICE_URL_OVERRIDE` |
| `AUTO_CONFIRM_POINTS` | not set (off) |
| **R2** | **not enabled on the account — the bucket binding is commented out in `env.production`. Uploads are refused with a clear message.** |
| Media service | running on the development laptop behind a Cloudflare quick tunnel; reachable, rejects unsigned requests |

### To turn on video analysis

1. Enable R2 in the dashboard: `https://dash.cloudflare.com/<account id>/r2/overview` → the button that
   adds R2 to the account, accepting its terms. R2 has a free allowance (10 GB, 1 M writes, 10 M reads
   a month); it needs a payment method and charges beyond the allowance. This does not change the
   Workers plan.
2. `npx wrangler r2 bucket create my-padel-coach-media`
3. Uncomment `r2_buckets` under `env.production` in `web/wrangler.jsonc`, then `npm run deploy`.
4. Run the verification checklist below.

### Media service on the laptop

`media-service/scripts/start-beta.ps1` starts the service (port 8090, `media-service/.venv`) and a quick
tunnel, then stores the tunnel's address in the Worker secret `MEDIA_SERVICE_URL_OVERRIDE`. A scheduled
task ("MyPadelCoach media service (beta)") runs it at every logon; `-Stop` stops both.

* **Analysis depends on the laptop.** If it is off, asleep or offline, uploads still succeed (once R2
  exists) and jobs wait; the cron sweeper re-dispatches a stalled job, up to the attempt limit, after
  which the job fails and the user can retry. A job in progress when the laptop stops resumes from its
  last stage checkpoint when the service starts again.
* A quick tunnel has no uptime guarantee and gets a new address on every start; the start script
  re-publishes it, which needs wrangler to still be logged in. A fixed address needs a domain on the
  Cloudflare account (named tunnel) or a real host.

## What runs on the current account without any billing

Checked on 27 Nov 2026 against the Workers limits documentation and, read-only, against the Free
account (`wrangler` lists two accounts, so set `CLOUDFLARE_ACCOUNT_ID` or `account_id` first).
Nothing was created, enabled or deployed.

| Piece | On Workers Free today | Blocker |
| --- | --- | --- |
| Worker + static web app | Deployable (100,000 requests/day, static assets free) | — |
| D1 database | Available (the account already has D1 databases) | — |
| Cron sweeper (every 5 min) | Available (5 cron triggers per account) | — |
| Queues + dead-letter queue | The API answers and the docs describe a free tier (24 h retention) | Not exercised; the free daily quota was not confirmed |
| R2 video storage | **Not available**: the API returns "Please enable R2 through the Cloudflare Dashboard" (10042) | Decision 1 |
| Python media service | **Nowhere to run on Cloudflare**: Containers need Workers Paid | Decisions 2 and 3 |

Because the Worker binds an R2 bucket, `wrangler deploy` fails until R2 exists. So today the web app
could be served, but no upload could be stored and no video analysed.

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
