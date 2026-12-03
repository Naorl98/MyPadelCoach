import { analyzePoint, buildReport } from '../shared/coach/engine';
import type { AnalysisInput, AnalysisOptions, Identity, PlayEvidence, PointAnalysis, PointSpec, TrackIn, TrackRow } from '../shared/coach/types';
import type { Env, JobMessage } from './env';
import { HttpError, logSafe, newId, now, signBody, signPath } from './lib';
import { polishReport } from './llm';
import { manualCalibrations, projectRows, withManualHeader } from './calibration';
import type { ManualCalibration } from '../shared/court';

export const keys = {
  prefix: (videoId: string) => `videos/${videoId}/`,
  source: (videoId: string) => `videos/${videoId}/source`,
  out: (videoId: string, rel: string) => `videos/${videoId}/out/${rel}`,
};

export interface VideoRow {
  id: string; user_id: string; title: string; filename: string; size_bytes: number; content_type: string;
  kind: 'clip' | 'match'; mode: AnalysisOptions['mode']; focus: string; level: 'beginner' | 'advanced';
  status: string; status_detail: string | null; source_key: string; upload_id: string | null; part_size: number;
  playback_key: string | null; input_key: string | null; duration: number | null; width: number | null; height: number | null;
  probe_json: string | null; quality_json: string | null; identity_json: string | null; calibration_json?: string | null; analysis_rev: number;
  /** set on a shared copy: the id of the video whose processed media this row reads */
  media_id?: string | null; shared_by?: string | null;
  created_at: number; updated_at: number;
}

export interface JobRow {
  id: string; video_id: string; type: 'ingest' | 'analyze'; status: string; stage: string | null; progress: number;
  attempts: number; max_attempts: number; rev: number; error: string | null; retryable: number; lease_token: string | null;
  heartbeat_at: number | null; created_at: number; updated_at: number;
}

export async function isDeleted(env: Env, videoId: string) {
  return !!(await env.DB.prepare('SELECT 1 FROM deleted_videos WHERE video_id = ?').bind(videoId).first());
}

// ------------------------------------------------------------------------------------------------
// Ingest jobs (heavy media processing on the external service)

export async function createIngestJob(env: Env, videoId: string): Promise<string> {
  const id = newId('j_');
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO jobs (id, video_id, type, status, attempts, max_attempts, created_at, updated_at) VALUES (?, ?, 'ingest', 'queued', 0, 3, ?, ?)`).bind(id, videoId, t, t),
    env.DB.prepare(`UPDATE videos SET status = 'processing', status_detail = NULL, updated_at = ? WHERE id = ?`).bind(t, videoId),
  ]);
  await env.JOBS.send({ type: 'ingest', jobId: id, videoId });
  return id;
}

/** Queue consumer: hand an ingest job to the media service. Safe under duplicate delivery. */
export async function dispatchIngest(env: Env, jobId: string): Promise<'ack' | 'retry'> {
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  if (!job || job.status === 'succeeded' || job.status === 'cancelled' || job.status === 'failed') return 'ack';
  if (await isDeleted(env, job.video_id)) return 'ack';
  // already handed over and alive: a duplicate delivery must not start a second run
  if ((job.status === 'dispatched' || job.status === 'running') && job.heartbeat_at && now() - job.heartbeat_at < STALE_MS) return 'ack';
  if (job.attempts >= job.max_attempts) {
    await failJob(env, job, 'max attempts reached', true);
    return 'ack';
  }
  const lease = newId('l_');
  const t = now();
  // optimistic claim: only one consumer wins this transition
  const claim = await env.DB.prepare(`UPDATE jobs SET status = 'dispatched', lease_token = ?, attempts = attempts + 1, heartbeat_at = ?, updated_at = ?, error = NULL
     WHERE id = ? AND status = ? AND attempts = ?`).bind(lease, t, t, job.id, job.status, job.attempts).run();
  if (!claim.meta.changes) return 'ack';
  const video = await env.DB.prepare('SELECT * FROM videos WHERE id = ?').bind(job.video_id).first<VideoRow>();
  if (!video) return 'ack';
  const base = env.PUBLIC_BASE_URL.replace(/\/$/, '');
  const body = JSON.stringify({
    job_id: job.id,
    lease,
    video_id: video.id,
    kind: video.kind,
    source_url: base + (await signPath(env.URL_SIGNING_SECRET, 'GET', `/internal/media/${video.id}/source`, 6 * 3600)),
    upload_url: base + (await signPath(env.URL_SIGNING_SECRET, 'PUT', `/internal/upload/${video.id}/${job.id}/`, 12 * 3600)),
    callback_url: `${base}/internal/jobs/${job.id}`,
  });
  try {
    const res = await fetch(`${mediaServiceUrl(env)}/v1/jobs`, {
      method: 'POST', body,
      headers: { 'content-type': 'application/json', 'x-mpc-signature': await signBody(env.SERVICE_SECRET, body) },
    });
    if (res.ok) {
      logSafe('ingest.dispatched', { jobId: job.id, attempt: job.attempts + 1 });
      return 'ack';
    }
    // service busy / unavailable: give the attempt back and retry later
    await env.DB.prepare(`UPDATE jobs SET status = 'queued', attempts = attempts - 1, lease_token = NULL, error = ?, updated_at = ? WHERE id = ? AND lease_token = ?`)
      .bind(`media service responded ${res.status}`, now(), job.id, lease).run();
    if (res.status >= 400 && res.status < 500 && res.status !== 429 && res.status !== 409) {
      await failJob(env, { ...job, lease_token: lease }, `media service rejected the job (${res.status})`, false);
      return 'ack';
    }
    return 'retry';
  } catch (e) {
    await env.DB.prepare(`UPDATE jobs SET status = 'queued', attempts = attempts - 1, lease_token = NULL, error = ?, updated_at = ? WHERE id = ? AND lease_token = ?`)
      .bind('media service unreachable', now(), job.id, lease).run();
    logSafe('ingest.dispatch_error', { jobId: job.id, error: e instanceof Error ? e.message : String(e) });
    return 'retry';
  }
}

export const STALE_MS = 5 * 60 * 1000;

async function failJob(env: Env, job: Pick<JobRow, 'id' | 'video_id' | 'lease_token'>, error: string, retryable: boolean) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`UPDATE jobs SET status = 'failed', error = ?, retryable = ?, updated_at = ? WHERE id = ?`).bind(error, retryable ? 1 : 0, t, job.id),
    env.DB.prepare(`UPDATE videos SET status = 'failed', status_detail = ?, updated_at = ? WHERE id = ? AND status IN ('processing', 'uploaded')`).bind(error, t, job.video_id),
  ]);
}

/** Authenticated callbacks from the media service. The lease must match the current dispatch. */
export async function handleJobCallback(env: Env, jobId: string, action: string, payload: any): Promise<Response> {
  const job = await env.DB.prepare('SELECT * FROM jobs WHERE id = ?').bind(jobId).first<JobRow>();
  // 409 tells the service to abort: the job was cancelled, re-dispatched, or the video deleted (job row gone)
  if (!job || job.lease_token !== payload.lease || job.status === 'cancelled' || job.status === 'succeeded' || (await isDeleted(env, job.video_id))) {
    return new Response(JSON.stringify({ error: 'stale_lease' }), { status: 409, headers: { 'content-type': 'application/json' } });
  }
  const t = now();
  if (action === 'progress') {
    await env.DB.prepare(`UPDATE jobs SET status = 'running', stage = ?, progress = ?, heartbeat_at = ?, updated_at = ? WHERE id = ? AND lease_token = ?`)
      .bind(String(payload.stage ?? ''), Math.max(0, Math.min(1, Number(payload.progress) || 0)), t, t, jobId, payload.lease).run();
    return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
  }
  if (action === 'fail') {
    const retryable = !!payload.retryable;
    const msg = String(payload.error ?? 'processing failed').slice(0, 500);
    if (retryable && job.attempts < job.max_attempts) {
      await env.DB.prepare(`UPDATE jobs SET status = 'queued', lease_token = NULL, error = ?, updated_at = ? WHERE id = ?`).bind(msg, t, jobId).run();
      await env.JOBS.send({ type: 'ingest', jobId, videoId: job.video_id }, { delaySeconds: 30 * job.attempts });
    } else {
      await failJob(env, job, msg, retryable);
    }
    return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
  }
  if (action === 'complete') {
    const r = payload.result ?? {};
    const header = await env.MEDIA.get(keys.out(job.video_id, 'input.json'));
    const playback = await env.MEDIA.head(keys.out(job.video_id, 'playback.mp4'));
    if (!header || !playback) throw new HttpError(422, 'artifacts_missing');
    const input = (await header.json()) as InputHeader;
    const video = await env.DB.prepare('SELECT * FROM videos WHERE id = ?').bind(job.video_id).first<VideoRow>();
    if (!video) throw new HttpError(404, 'video_not_found');
    const stmts: D1PreparedStatement[] = [
      env.DB.prepare(`UPDATE jobs SET status = 'succeeded', progress = 1, stage = 'done', heartbeat_at = ?, updated_at = ? WHERE id = ? AND lease_token = ?`).bind(t, t, jobId, payload.lease),
      env.DB.prepare(`UPDATE videos SET playback_key = ?, input_key = ?, duration = ?, width = ?, height = ?, probe_json = ?, quality_json = ?, status = ?, status_detail = NULL, updated_at = ? WHERE id = ?`)
        .bind(keys.out(job.video_id, 'playback.mp4'), keys.out(job.video_id, 'input.json'), input.video.duration, input.video.width, input.video.height,
          JSON.stringify(input.video.source ?? {}), JSON.stringify({ ...input.quality, timings: r.timings ?? input.timings ?? null }),
          'analyzing', t, job.video_id), // the report does not wait for the user: without a selected player it is a general one
    ];
    // point proposals: only when the user has not edited boundaries yet (retries must not duplicate points)
    const existing = await env.DB.prepare(`SELECT COUNT(*) AS n FROM points WHERE video_id = ?`).bind(job.video_id).first<{ n: number }>();
    if (!existing?.n) {
      // no exchange found means no point: the whole file is never offered as one
      const proposals = input.points;
      proposals.forEach((p, i) => stmts.push(env.DB.prepare(`INSERT INTO points (id, video_id, idx, start_s, end_s, source, confidence, play_json, status, rev, updated_at) VALUES (?, ?, ?, ?, ?, 'auto', ?, ?, 'pending', 0, ?)`)
        .bind(newId('p_'), job.video_id, i, p.start, p.end, p.confidence ?? null, (p as { play?: unknown }).play ? JSON.stringify((p as { play?: unknown }).play) : null, t)));
    }
    await env.DB.batch(stmts);
    logSafe('ingest.completed', { jobId, videoId: job.video_id });
    await enqueueAnalysis(env, job.video_id, null);
    return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
  }
  throw new HttpError(404, 'unknown_action');
}

/** Cron: recover jobs whose service run stopped heart-beating, and queued jobs whose message was lost. */
export async function sweepStaleJobs(env: Env) {
  const t = now();
  const stale = await env.DB.prepare(`SELECT * FROM jobs WHERE type = 'ingest' AND ((status IN ('dispatched', 'running') AND heartbeat_at < ?) OR (status = 'queued' AND updated_at < ?)) LIMIT 50`)
    .bind(t - STALE_MS, t - 10 * 60 * 1000).all<JobRow>();
  for (const job of stale.results ?? []) {
    if (await isDeleted(env, job.video_id)) continue;
    if (job.attempts >= job.max_attempts) {
      await failJob(env, job, 'processing stopped responding', true);
      continue;
    }
    await env.DB.prepare(`UPDATE jobs SET status = 'queued', lease_token = NULL, error = 'recovered after a stalled run', updated_at = ? WHERE id = ? AND status = ?`).bind(t, job.id, job.status).run();
    await env.JOBS.send({ type: 'ingest', jobId: job.id, videoId: job.video_id });
    logSafe('ingest.recovered', { jobId: job.id });
  }
  // analysis points stuck in pending for a long time (lost message): re-enqueue
  const pending = await env.DB.prepare(`SELECT p.id, p.video_id, v.analysis_rev FROM points p JOIN videos v ON v.id = p.video_id
      WHERE p.status = 'pending' AND v.status IN ('analyzing', 'ready') AND v.input_key IS NOT NULL AND p.updated_at < ? LIMIT 100`).bind(t - 10 * 60 * 1000).all<{ id: string; video_id: string; analysis_rev: number }>();
  for (const p of pending.results ?? []) {
    await env.DB.prepare('UPDATE points SET updated_at = ? WHERE id = ?').bind(t, p.id).run();
    await env.JOBS.send({ type: 'analyze', videoId: p.video_id, rev: p.analysis_rev, pointId: p.id });
  }
  // all points done but the report message was lost: rebuild (idempotent)
  const noReport = await env.DB.prepare(`SELECT v.id, v.analysis_rev FROM videos v WHERE v.status = 'analyzing' AND v.updated_at < ?
      AND NOT EXISTS (SELECT 1 FROM points p WHERE p.video_id = v.id AND (p.status = 'pending' OR p.rev != v.analysis_rev)) LIMIT 50`)
    .bind(t - 5 * 60 * 1000).all<{ id: string; analysis_rev: number }>();
  for (const v of noReport.results ?? []) {
    await env.DB.prepare('UPDATE videos SET updated_at = ? WHERE id = ?').bind(t, v.id).run();
    await env.JOBS.send({ type: 'report', videoId: v.id, rev: v.analysis_rev });
  }
}

// ------------------------------------------------------------------------------------------------
// Analysis (coaching engine) — runs in the Worker, per point, guarded by analysis_rev

export interface InputHeader extends Omit<AnalysisInput, 'tracks'> {
  tracks: Omit<TrackIn, 'frames'>[];
  chunk_seconds: number;
  chunks: number;
  timings?: unknown;
  video: AnalysisInput['video'] & { source?: unknown };
}

/** Load the analysis input restricted to [start, end] (only the overlapping time chunks are read). */
export async function loadInput(env: Env, videoId: string, start: number, end: number, manual: ManualCalibration[] = []): Promise<AnalysisInput> {
  const h = await env.MEDIA.get(keys.out(videoId, 'input.json'));
  if (!h) throw new Error('analysis input missing');
  const header = withManualHeader((await h.json()) as InputHeader, manual);
  const cs = header.chunk_seconds;
  const first = Math.max(0, Math.floor((start - 1) / cs)), last = Math.min(header.chunks - 1, Math.floor((end + 1) / cs));
  const frames = new Map<number, TrackRow[]>();
  for (let c = first; c <= last; c++) {
    const obj = await env.MEDIA.get(keys.out(videoId, `chunks/c${String(c).padStart(4, '0')}.json`));
    if (!obj) continue;
    const chunk = (await obj.json()) as Record<string, TrackRow[]>;
    for (const [id, rows] of Object.entries(chunk)) {
      const keep = rows.filter((r) => r[0] >= start - 1 && r[0] <= end + 1);
      if (keep.length) frames.set(Number(id), [...(frames.get(Number(id)) ?? []), ...keep]);
    }
  }
  // a manual court calibration is applied here, to the rows of this window only: the stored tracking is reused
  return { ...header, tracks: header.tracks.map((tr) => ({ ...tr, frames: projectRows(manual, frames.get(tr.id) ?? []) })) };
}

export async function enqueueAnalysis(env: Env, videoId: string, pointIds: string[] | null) {
  const v = await env.DB.prepare('SELECT analysis_rev FROM videos WHERE id = ?').bind(videoId).first<{ analysis_rev: number }>();
  if (!v) return;
  const pts = await env.DB.prepare('SELECT id FROM points WHERE video_id = ? ORDER BY idx').bind(videoId).all<{ id: string }>();
  const ids = (pts.results ?? []).map((p) => p.id).filter((id) => !pointIds || pointIds.includes(id));
  if (!ids.length) {
    await env.JOBS.send({ type: 'report', videoId, rev: v.analysis_rev });
    return;
  }
  await env.JOBS.sendBatch(ids.map((id) => ({ body: { type: 'analyze', videoId, rev: v.analysis_rev, pointId: id } as JobMessage })));
}

export function optionsFor(video: VideoRow, locale: 'he' | 'en' = 'he'): AnalysisOptions {
  let focus: AnalysisOptions['focus'] = [];
  try { focus = JSON.parse(video.focus); } catch { /* default */ }
  return { mode: video.mode, level: video.level, focus, locale };
}

/** The beta media service sits behind a tunnel whose address changes on restart; the start script stores the
 *  current address as the secret MEDIA_SERVICE_URL_OVERRIDE, which wins over the configured variable. */
export function mediaServiceUrl(env: Pick<Env, 'MEDIA_SERVICE_URL' | 'MEDIA_SERVICE_URL_OVERRIDE'>): string {
  return (env.MEDIA_SERVICE_URL_OVERRIDE || env.MEDIA_SERVICE_URL).replace(/\/$/, '');
}

/** A point counts as play when a person set or confirmed it; the visual check counts only if the operator opted in. */
export function specOf(env: Pick<Env, 'AUTO_CONFIRM_POINTS'>, p: { id: string; idx: number; start_s: number; end_s: number; source: string; play_json?: string | null }): PointSpec {
  let play: PlayEvidence | null = null;
  try { play = p.play_json ? (JSON.parse(p.play_json) as PlayEvidence) : null; } catch { play = null; }
  // v2 evidence (the exchange detector) establishes play on its own, for the validated finding categories only.
  // AUTO_CONFIRM_POINTS is the older operator switch for the v1 movement check and stays off.
  const byEvidence = play?.v === 2 && play.status === 'supported';
  const confirmed = p.source === 'user' || byEvidence || (env.AUTO_CONFIRM_POINTS === 'on' && play?.status === 'corroborated');
  return { id: p.id, idx: p.idx, start: p.start_s, end: p.end_s, confirmed, auto: confirmed && p.source !== 'user', play };
}

/** Analyze one point. Writes only if the video's analysis_rev is unchanged (stale results are discarded). */
export async function runPointAnalysis(env: Env, msg: { videoId: string; rev: number; pointId: string }, finalAttempt: boolean): Promise<void> {
  if (await isDeleted(env, msg.videoId)) return;
  const video = await env.DB.prepare('SELECT * FROM videos WHERE id = ?').bind(msg.videoId).first<VideoRow>();
  if (!video || video.analysis_rev !== msg.rev || !video.input_key) return;
  const point = await env.DB.prepare('SELECT * FROM points WHERE id = ? AND video_id = ?').bind(msg.pointId, msg.videoId).first<any>();
  if (!point) return;
  const spec = specOf(env, point);
  try {
    const input = await loadInput(env, video.media_id ?? msg.videoId, spec.start, spec.end, manualCalibrations(video));
    const identity = video.identity_json ? (JSON.parse(video.identity_json) as Identity) : null; // null: general report
    const analysis = analyzePoint(input, identity, spec, optionsFor(video), video.id);
    const res = await env.DB.prepare(`UPDATE points SET status = ?, status_detail = ?, result_json = ?, rev = ?, updated_at = ?
        WHERE id = ? AND (SELECT analysis_rev FROM videos WHERE id = ?) = ?`)
      .bind(analysis.status, analysis.statusReason, JSON.stringify(analysis), msg.rev, now(), spec.id, msg.videoId, msg.rev).run();
    if (!res.meta.changes) return; // superseded by a newer correction
  } catch (e) {
    if (!finalAttempt) throw e; // let the queue retry
    await env.DB.prepare(`UPDATE points SET status = 'failed', status_detail = ?, rev = ?, updated_at = ? WHERE id = ? AND (SELECT analysis_rev FROM videos WHERE id = ?) = ?`)
      .bind(String(e instanceof Error ? e.message : e).slice(0, 300), msg.rev, now(), spec.id, msg.videoId, msg.rev).run();
  }
  await env.JOBS.send({ type: 'report', videoId: msg.videoId, rev: msg.rev });
}

/** Build the report once every point has a result for the current rev. Idempotent. */
export async function buildVideoReport(env: Env, videoId: string, rev: number): Promise<void> {
  if (await isDeleted(env, videoId)) return;
  const video = await env.DB.prepare('SELECT * FROM videos WHERE id = ?').bind(videoId).first<VideoRow>();
  if (!video || video.analysis_rev !== rev || !video.input_key) return;
  const pts = (await env.DB.prepare('SELECT * FROM points WHERE video_id = ? ORDER BY idx').bind(videoId).all<any>()).results ?? [];
  if (pts.some((p) => p.rev !== rev || p.status === 'pending')) return; // other points still running
  const h = await env.MEDIA.get(keys.out(video.media_id ?? videoId, 'input.json'));
  if (!h) return;
  const header = withManualHeader((await h.json()) as InputHeader, manualCalibrations(video));
  const input: AnalysisInput = { ...header, tracks: header.tracks.map((tr) => ({ ...tr, frames: [] })) };
  const base = buildReport({
    videoId, rev, input, opts: optionsFor(video), general: !video.identity_json,
    points: pts.map((p) => ({
      spec: specOf(env, p),
      analysis: p.result_json && p.status !== 'failed' ? (JSON.parse(p.result_json) as PointAnalysis) : null,
      failed: p.status === 'failed',
    })),
  });
  const report = await polishReport(env, base); // optional; falls back to deterministic text
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`INSERT INTO reports (video_id, rev, report_json, created_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(video_id) DO UPDATE SET rev = excluded.rev, report_json = excluded.report_json, created_at = excluded.created_at
       WHERE excluded.rev >= reports.rev`).bind(videoId, rev, JSON.stringify(report), t),
    env.DB.prepare(`UPDATE videos SET status = 'ready', updated_at = ? WHERE id = ? AND analysis_rev = ?`).bind(t, videoId, rev),
  ]);
}
