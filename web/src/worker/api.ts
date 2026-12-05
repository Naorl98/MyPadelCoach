import { routeMarket } from './market';
import { routeSocial } from './social';
import { z } from 'zod';
import { assertSameOrigin, getSession } from './auth';
import { routeAccount } from './account';
import { routeAuth } from './authflow';
import { routeShares, videoShares } from './shares';
import { onVideoDeleted, routeFeed, routePostInternal } from './feed';
import { routeChat } from './chat';
import { onVideoDeletedForReels, routeReelInternal, routeReels } from './reels';
import { routeVenues } from './venues';
import type { Env } from './env';
import { bottomEdgeY, manualCalibrations, sameSpan, segmentStates, withManualSummary } from './calibration';
import { createIngestJob, enqueueAnalysis, handleJobCallback, InputHeader, isDeleted, JobRow, keys, VideoRow, mediaServiceUrl } from './jobs';
import { LANDMARKS, ManualCalibration, solveCalibration } from '../shared/court';
import { HttpError, json, logSafe, newId, now, readJson, signBody, signPath, verifyBody, verifyPath } from './lib';

const PART_SIZE = 16 * 1024 * 1024; // 16 MiB parts: under the Worker request-body limit, resumable per part
const ALLOWED_TYPES = ['video/mp4', 'video/quicktime', 'video/x-m4v', 'video/mov'];

const CreateVideo = z.object({
  filename: z.string().min(1).max(200),
  size: z.number().int().positive(),
  contentType: z.string().max(100),
  mode: z.enum(['good', 'bad', 'open', 'points', 'match']),
  focus: z.array(z.enum(['positioning', 'recovery', 'footwork', 'coordination'])).max(4).default([]),
  level: z.enum(['beginner', 'advanced']).default('beginner'),
  title: z.string().max(120).optional(),
});

const IdentityBody = z.object({
  me: z.array(z.number().int()).min(1).max(20),
  partner: z.array(z.number().int()).max(20).default([]),
  opp1: z.array(z.number().int()).max(20).default([]),
  opp2: z.array(z.number().int()).max(20).default([]),
});

const PointsBody = z.object({
  points: z.array(z.object({ id: z.string().optional(), start: z.number().nonnegative(), end: z.number().positive(), confirmed: z.boolean().optional() })).min(1).max(500),
});

const CalibrationBody = z.object({
  t: z.number().nonnegative(),
  points: z.array(z.object({ id: z.string().max(16), x: z.number().finite(), y: z.number().finite() })).min(4).max(LANDMARKS.length),
});

export async function routeApi(req: Request, env: Env, url: URL): Promise<Response> {
  assertSameOrigin(req);
  const p = url.pathname.replace(/\/+$/, '');
  const m = req.method;

  // storage=false: the R2 bucket is not bound (R2 not enabled on the account yet), so uploads are refused
  if (p === '/api/health') return json({ ok: true, env: env.ENVIRONMENT, storage: !!env.MEDIA });

  const found = await getSession(req, env);
  // Open to everyone: who am I, registration, the verification code, sign-in and sign-out.
  const auth = await routeAuth(req, env, p, m, found, url);
  if (auth) return auth;
  // Everything else needs an account whose e-mail address is verified.
  if (!found?.account) throw new HttpError(401, 'sign_in_required');
  if (!found.verified) throw new HttpError(403, 'email_unverified');
  const session = found;
  const withCookie = (r: Response) => r;
  const handled = (await routeAccount(req, env, p, m, session, url)) ?? (await routeSocial(req, env, p, m, session)) ?? (await routeMarket(req, env, p, m, session, url)) ?? (await routeReels(req, env, p, m, session)) ?? (await routeVenues(req, env, p, m, session, url)) ?? (await routeShares(req, env, p, m, session)) ?? (await routeFeed(req, env, p, m, session, url)) ?? (await routeChat(req, env, p, m, session, url));
  if (handled) return withCookie(handled);

  if (p === '/api/videos' && m === 'GET') {
    const rows = await env.DB.prepare(`SELECT v.id, v.title, v.kind, v.mode, v.status, v.status_detail, v.duration, v.created_at,
        (SELECT status FROM jobs j WHERE j.video_id = v.id ORDER BY created_at DESC LIMIT 1) AS job_status,
        (SELECT progress FROM jobs j WHERE j.video_id = v.id ORDER BY created_at DESC LIMIT 1) AS job_progress,
        (SELECT retryable FROM jobs j WHERE j.video_id = v.id ORDER BY created_at DESC LIMIT 1) AS job_retryable,
        json_extract(r.report_json, '$.needsConfirmation') AS needs_confirmation,
        json_array_length(r.report_json, '$.findings') AS findings_n,
        json_extract(r.report_json, '$.headline') AS headline,
        json_extract(r.report_json, '$.general') AS general,
        json_extract(r.report_json, '$.sections[0].status') AS court_status,
        (SELECT COUNT(*) FROM points pt WHERE pt.video_id = v.id AND pt.status IN ('partial', 'skipped', 'failed')) AS points_limited,
        CASE WHEN v.media_id IS NULL THEN NULL ELSE IFNULL((SELECT IFNULL(o.display_name, o.username) FROM users o WHERE o.id = v.shared_by), '') END AS shared_from,
        (SELECT COUNT(*) FROM video_shares vs WHERE vs.video_id = v.id AND vs.accepted_by IS NOT NULL AND vs.revoked_at IS NULL) AS shared_with
        FROM videos v LEFT JOIN reports r ON r.video_id = v.id AND r.rev = v.analysis_rev WHERE v.user_id = ? AND v.status != 'deleting' ORDER BY v.created_at DESC LIMIT 100`).bind(session.userId).all();
    return json({ videos: rows.results ?? [] });
  }

  if (p === '/api/videos' && m === 'POST') {
    const body = CreateVideo.safeParse(await readJson(req));
    if (!body.success) throw new HttpError(400, 'invalid_request', body.error.issues.map((i) => i.message).join('; '));
    const b = body.data;
    const max = Number(env.MAX_UPLOAD_BYTES ?? 8 * 1024 ** 3);
    if (b.size > max) throw new HttpError(413, 'file_too_large', `max ${Math.round(max / 1024 ** 3)} GB`);
    const ext = b.filename.toLowerCase().split('.').pop() ?? '';
    if (!ALLOWED_TYPES.includes(b.contentType.toLowerCase()) && !['mp4', 'mov', 'm4v'].includes(ext)) throw new HttpError(415, 'unsupported_type', 'MP4 or MOV only');
    const id = newId('v_');
    const kind = b.mode === 'match' || b.mode === 'points' ? 'match' : 'clip';
    if (!env.MEDIA) throw new HttpError(503, 'storage_unavailable');
    const mpu = await env.MEDIA.createMultipartUpload(keys.source(id), { httpMetadata: { contentType: b.contentType || 'video/mp4' } });
    const t = now();
    await env.DB.prepare(`INSERT INTO videos (id, user_id, title, filename, size_bytes, content_type, kind, mode, focus, level, status, source_key, upload_id, part_size, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'uploading', ?, ?, ?, ?, ?)`)
      .bind(id, session.userId, b.title || b.filename, b.filename, b.size, b.contentType || 'video/mp4', kind, b.mode, JSON.stringify(b.focus), b.level, keys.source(id), mpu.uploadId, PART_SIZE, t, t).run();
    logSafe('video.created', { videoId: id, size: b.size, kind });
    return json({ videoId: id, partSize: PART_SIZE, parts: Math.ceil(b.size / PART_SIZE) }, 201);
  }

  const vm = /^\/api\/videos\/(v_[a-z0-9]+)(\/.*)?$/.exec(p);
  if (!vm) throw new HttpError(404, 'not_found');
  const videoId = vm[1];
  const sub = vm[2] ?? '';
  const video = await env.DB.prepare('SELECT * FROM videos WHERE id = ? AND user_id = ?').bind(videoId, session.userId).first<VideoRow>();
  if (!video || video.status === 'deleting') throw new HttpError(404, 'not_found'); // also hides other users' videos
  const mediaId = video.media_id ?? video.id; // a shared copy reads the original's processed media
  if (sub.startsWith('/shares')) return videoShares(req, env, video, sub, m, session);

  // ---- upload (resumable multipart) ---------------------------------------------------------
  if (sub === '/upload' && m === 'GET') {
    const parts = await env.DB.prepare('SELECT part_number, size_bytes FROM upload_parts WHERE video_id = ? ORDER BY part_number').bind(videoId).all();
    return json({ status: video.status, partSize: video.part_size, size: video.size_bytes, uploadedParts: (parts.results ?? []).map((r: any) => r.part_number) });
  }
  const pm = /^\/parts\/(\d+)$/.exec(sub);
  if (pm && m === 'PUT') {
    if (video.status !== 'uploading' || !video.upload_id) throw new HttpError(409, 'not_uploading');
    const n = Number(pm[1]);
    const total = Math.ceil(video.size_bytes / video.part_size);
    if (n < 1 || n > total) throw new HttpError(400, 'bad_part_number');
    const expected = n < total ? video.part_size : video.size_bytes - video.part_size * (total - 1);
    const len = Number(req.headers.get('content-length') ?? -1);
    if (len !== expected) throw new HttpError(400, 'bad_part_size', `expected ${expected} bytes`);
    if (!req.body) throw new HttpError(400, 'empty_body');
    const mpu = env.MEDIA.resumeMultipartUpload(video.source_key, video.upload_id);
    const part = await mpu.uploadPart(n, req.body);
    await env.DB.prepare(`INSERT INTO upload_parts (video_id, part_number, etag, size_bytes) VALUES (?, ?, ?, ?)
        ON CONFLICT(video_id, part_number) DO UPDATE SET etag = excluded.etag, size_bytes = excluded.size_bytes`).bind(videoId, n, part.etag, len).run();
    return json({ part: n, ok: true });
  }
  if (sub === '/complete' && m === 'POST') {
    if (video.status !== 'uploading') {
      const job = await latestJob(env, videoId);
      return json({ status: video.status, jobId: job?.id ?? null }); // idempotent
    }
    const total = Math.ceil(video.size_bytes / video.part_size);
    const parts = (await env.DB.prepare('SELECT part_number, etag FROM upload_parts WHERE video_id = ? ORDER BY part_number').bind(videoId).all<{ part_number: number; etag: string }>()).results ?? [];
    if (parts.length !== total) throw new HttpError(409, 'parts_missing', `${parts.length}/${total} parts uploaded`);
    const mpu = env.MEDIA.resumeMultipartUpload(video.source_key, video.upload_id!);
    await mpu.complete(parts.map((x) => ({ partNumber: x.part_number, etag: x.etag })));
    await env.DB.batch([
      env.DB.prepare(`UPDATE videos SET status = 'uploaded', upload_id = NULL, updated_at = ? WHERE id = ?`).bind(now(), videoId),
      env.DB.prepare('DELETE FROM upload_parts WHERE video_id = ?').bind(videoId),
    ]);
    const jobId = await createIngestJob(env, videoId);
    return json({ status: 'processing', jobId });
  }

  // ---- detail ---------------------------------------------------------------------------------
  if (sub === '' && m === 'GET') {
    const job = await latestJob(env, videoId);
    const points = (await env.DB.prepare('SELECT id, idx, start_s, end_s, source, confidence, play_json, status, status_detail, rev FROM points WHERE video_id = ? ORDER BY idx').bind(videoId).all()).results ?? [];
    const report = await env.DB.prepare('SELECT rev, report_json FROM reports WHERE video_id = ?').bind(videoId).first<{ rev: number; report_json: string }>();
    return json({
      video: publicVideo(video),
      job: job ? { id: job.id, type: job.type, status: job.status, stage: job.stage, progress: job.progress, attempts: job.attempts, maxAttempts: job.max_attempts, error: job.error, retryable: !!job.retryable, updatedAt: job.updated_at } : null,
      points,
      report: report ? { rev: report.rev, current: report.rev === video.analysis_rev, data: JSON.parse(report.report_json) } : null,
    });
  }
  if (sub === '/selection' && m === 'GET') {
    const obj = await env.MEDIA.get(keys.out(mediaId, 'summary.json'));
    if (!obj) throw new HttpError(409, 'not_ready');
    return json(withManualSummary((await obj.json()) as Parameters<typeof withManualSummary>[0], manualCalibrations(video)));
  }
  if (sub === '/media-urls' && m === 'GET') {
    // scoped, expiring URLs for playback and images (1 h); bound to this video's paths
    const names = (url.searchParams.get('names') ?? 'playback.mp4').split(',').slice(0, 200);
    const out: Record<string, string> = {};
    for (const n of names) {
      if (!/^[a-z0-9_./-]+$/i.test(n) || n.includes('..')) continue;
      out[n] = await signPath(env.URL_SIGNING_SECRET, 'GET', `/media/${mediaId}/${n}`, 3600);
    }
    return json({ urls: out, expiresIn: 3600 });
  }

  // ---- manual court calibration -------------------------------------------------------------
  if (sub === '/calibration') {
    const h = await env.MEDIA.get(keys.out(mediaId, 'input.json'));
    if (!h) throw new HttpError(409, 'not_ready');
    const header = (await h.json()) as InputHeader;
    const manual = manualCalibrations(video);
    const state = (list: ManualCalibration[]) => ({
      width: header.video.width, height: header.video.height,
      segments: segmentStates(header, list),
      manual: list.map((c) => ({ start: c.start, end: c.end, t: c.t, points: c.points, check: c.check, support: c.support })),
    });
    if (m === 'GET') return json(state(manual));
    if (m === 'DELETE') {
      if (!manual.length) return json(state(manual));
      await bumpRev(env, videoId, { calibration: null, resetAllPoints: true });
      await enqueueAnalysis(env, videoId, null);
      return json(state([]));
    }
    if (m === 'POST') {
      const body = CalibrationBody.safeParse(await readJson(req));
      if (!body.success) throw new HttpError(400, 'invalid_calibration');
      // One marked frame describes the court only while the picture does not move: the calibration is bound
      // to the static camera segment that contains the frame, and refused where the camera or crop moves.
      const seg = header.camera_segments.find((s) => body.data.t >= s.start - 0.26 && body.data.t <= s.end + 0.26);
      // a view rebuilt from a sliding crop is steady only in its own coordinates: a frame of the video is not
      if (!seg || !seg.static || seg.stabilized) return json({ error: 'calibration_rejected', problem: 'camera_moving', landmark: null }, 422);
      const { width: w, height: hgt } = header.video;
      const solved = solveCalibration(w, hgt, body.data.points);
      if (!solved.ok || !solved.model || !solved.check || !solved.support) {
        return json({ error: 'calibration_rejected', problem: solved.problem, landmark: solved.landmark, check: solved.check }, 422);
      }
      const bottom = bottomEdgeY(w, hgt, solved.model.k1, solved.model.H);
      const cal: ManualCalibration = {
        start: seg.start, end: seg.end, t: body.data.t, w, h: hgt, k1: solved.model.k1, H: solved.model.H,
        points: body.data.points.map((q) => ({ id: q.id, x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 })),
        check: solved.check,
        support: [solved.support[0], bottom === null ? solved.support[1] : Math.max(solved.support[0], Math.min(solved.support[1], bottom))],
        savedAt: now(),
      };
      const list = [...manual.filter((c) => !sameSpan(c, seg)), cal];
      // players and confirmed boundaries are kept; every point is recomputed under a new revision, so a
      // report built with the previous calibration (or none) can no longer be shown as current
      await bumpRev(env, videoId, { calibration: JSON.stringify(list), resetAllPoints: true });
      await enqueueAnalysis(env, videoId, null);
      logSafe('calibration.saved', { videoId, points: cal.points.length, maxHoldOutM: cal.check.maxHoldOutM });
      return json(state(list));
    }
  }

  // ---- corrections ----------------------------------------------------------------------------
  if (sub === '/identity' && m === 'POST') {
    const body = IdentityBody.safeParse(await readJson(req));
    if (!body.success) throw new HttpError(400, 'invalid_identity');
    const sel = await env.MEDIA.get(keys.out(mediaId, 'summary.json'));
    if (!sel) throw new HttpError(409, 'not_ready');
    const known = new Set(((await sel.json()) as { tracks: { id: number }[] }).tracks.map((t) => t.id));
    const all = [...body.data.me, ...body.data.partner, ...body.data.opp1, ...body.data.opp2];
    if (all.some((id) => !known.has(id))) throw new HttpError(400, 'unknown_track');
    if (new Set(all).size !== all.length) throw new HttpError(400, 'track_assigned_twice');
    await bumpRev(env, videoId, { identity: JSON.stringify(body.data), resetAllPoints: true });
    await enqueueAnalysis(env, videoId, null);
    return json({ ok: true });
  }
  if (sub === '/points' && m === 'PUT') {
    const body = PointsBody.safeParse(await readJson(req, 512 * 1024));
    if (!body.success) throw new HttpError(400, 'invalid_points');
    const dur = video.duration ?? 0;
    const pts = [...body.data.points].sort((a, b) => a.start - b.start);
    for (let i = 0; i < pts.length; i++) {
      if (pts[i].end <= pts[i].start || pts[i].end > dur + 0.05) throw new HttpError(400, 'point_out_of_range');
      if (i && pts[i].start < pts[i - 1].end) throw new HttpError(400, 'points_overlap');
    }
    const existing = (await env.DB.prepare('SELECT id, start_s, end_s, source FROM points WHERE video_id = ?').bind(videoId).all<{ id: string; start_s: number; end_s: number; source: string }>()).results ?? [];
    const byId = new Map(existing.map((e) => [e.id, e]));
    const changed: string[] = [];
    const t = now();
    const stmts: D1PreparedStatement[] = [];
    const keep = new Set<string>();
    pts.forEach((pt, i) => {
      const old = pt.id ? byId.get(pt.id) : undefined;
      const same = old && Math.abs(old.start_s - pt.start) < 0.01 && Math.abs(old.end_s - pt.end) < 0.01;
      if (old && same && pt.confirmed && old.source !== 'user') {
        // the user confirms an automatic proposal as it stands: it becomes theirs and is analysed
        keep.add(old.id);
        changed.push(old.id);
        stmts.push(env.DB.prepare(`UPDATE points SET idx = ?, source = 'user', status = 'pending', result_json = NULL, updated_at = ? WHERE id = ?`).bind(i, t, old.id));
      } else if (old && same) {
        keep.add(old.id);
        stmts.push(env.DB.prepare('UPDATE points SET idx = ? WHERE id = ?').bind(i, old.id));
      } else if (old) {
        keep.add(old.id);
        changed.push(old.id);
        stmts.push(env.DB.prepare(`UPDATE points SET idx = ?, start_s = ?, end_s = ?, source = 'user', status = 'pending', result_json = NULL, updated_at = ? WHERE id = ?`).bind(i, pt.start, pt.end, t, old.id));
      } else {
        const id = newId('p_');
        changed.push(id);
        stmts.push(env.DB.prepare(`INSERT INTO points (id, video_id, idx, start_s, end_s, source, status, rev, updated_at) VALUES (?, ?, ?, ?, ?, 'user', 'pending', -1, ?)`).bind(id, videoId, i, pt.start, pt.end, t));
      }
    });
    for (const e of existing) if (!keep.has(e.id)) stmts.push(env.DB.prepare('DELETE FROM points WHERE id = ?').bind(e.id));
    // one transaction: bump rev first (in-flight results for old boundaries become stale), apply the edits,
    // then carry unchanged points' results (identity unchanged) over to the new rev
    const [bump, ...carry] = bumpRevStmts(env, videoId, { carryOverExcept: changed });
    await env.DB.batch([bump, ...stmts, ...carry]);
    await enqueueAnalysis(env, videoId, changed);
    return json({ ok: true, changed });
  }
  const rm = /^\/points\/(p_[a-z0-9]+)\/rerun$/.exec(sub);
  if (rm && m === 'POST') {
    const pt = await env.DB.prepare('SELECT id FROM points WHERE id = ? AND video_id = ?').bind(rm[1], videoId).first();
    if (!pt) throw new HttpError(404, 'point_not_found');
    const [bump, ...carry] = bumpRevStmts(env, videoId, { carryOverExcept: [rm[1]] });
    await env.DB.batch([bump, env.DB.prepare(`UPDATE points SET status = 'pending', updated_at = ? WHERE id = ?`).bind(now(), rm[1]), ...carry]);
    await enqueueAnalysis(env, videoId, [rm[1]]);
    return json({ ok: true });
  }

  // ---- job control ------------------------------------------------------------------------------
  if (sub === '/retry' && m === 'POST') {
    const job = await latestJob(env, videoId);
    if (video.status === 'uploading') throw new HttpError(409, 'still_uploading');
    if (job && (job.status === 'queued' || job.status === 'dispatched' || job.status === 'running')) return json({ ok: true, jobId: job.id });
    if (!video.input_key) return json({ ok: true, jobId: await createIngestJob(env, videoId) });
    // media already processed: retry analysis of failed / pending points
    const failed = ((await env.DB.prepare(`SELECT id FROM points WHERE video_id = ? AND status IN ('failed', 'pending')`).bind(videoId).all<{ id: string }>()).results ?? []).map((r) => r.id);
    await bumpRev(env, videoId, { carryOverExcept: failed });
    await enqueueAnalysis(env, videoId, failed);
    return json({ ok: true });
  }
  if (sub === '/cancel' && m === 'POST') {
    const job = await latestJob(env, videoId);
    if (!job || !['queued', 'dispatched', 'running'].includes(job.status)) return json({ ok: true, cancelled: false });
    const t = now();
    await env.DB.batch([
      env.DB.prepare(`UPDATE jobs SET status = 'cancelled', lease_token = NULL, updated_at = ? WHERE id = ?`).bind(t, job.id),
      env.DB.prepare(`UPDATE videos SET status = 'failed', status_detail = 'cancelled', updated_at = ? WHERE id = ?`).bind(t, videoId),
    ]);
    await notifyServiceCancel(env, job.id);
    return json({ ok: true, cancelled: true });
  }
  if (sub === '' && m === 'DELETE') {
    await deleteVideo(env, video);
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}

function publicVideo(v: VideoRow) {
  return {
    id: v.id, title: v.title, filename: v.filename, size: v.size_bytes, kind: v.kind, mode: v.mode, level: v.level,
    focus: JSON.parse(v.focus || '[]'), status: v.status, statusDetail: v.status_detail, duration: v.duration, width: v.width, height: v.height,
    identity: v.identity_json ? JSON.parse(v.identity_json) : null, analysisRev: v.analysis_rev, quality: v.quality_json ? JSON.parse(v.quality_json) : null,
    shared: !!v.media_id,
    createdAt: v.created_at,
  };
}

async function latestJob(env: Env, videoId: string) {
  return env.DB.prepare('SELECT * FROM jobs WHERE video_id = ? ORDER BY created_at DESC LIMIT 1').bind(videoId).first<JobRow>();
}

/** Every correction bumps analysis_rev so in-flight results for the old state are discarded. */
async function bumpRev(env: Env, videoId: string, o: { identity?: string; calibration?: string | null; resetAllPoints?: boolean; carryOverExcept?: string[] }) {
  await env.DB.batch(bumpRevStmts(env, videoId, o));
}

/** Statements for a rev bump, so callers can run it in the same transaction as their point changes. */
function bumpRevStmts(env: Env, videoId: string, o: { identity?: string; calibration?: string | null; resetAllPoints?: boolean; carryOverExcept?: string[] }): D1PreparedStatement[] {
  const t = now();
  const stmts: D1PreparedStatement[] = [];
  if (o.calibration !== undefined) stmts.push(env.DB.prepare(`UPDATE videos SET calibration_json = ?, analysis_rev = analysis_rev + 1, status = CASE WHEN input_key IS NULL THEN status ELSE 'analyzing' END, updated_at = ? WHERE id = ?`).bind(o.calibration, t, videoId));
  else if (o.identity) stmts.push(env.DB.prepare(`UPDATE videos SET identity_json = ?, analysis_rev = analysis_rev + 1, status = 'analyzing', updated_at = ? WHERE id = ?`).bind(o.identity, t, videoId));
  else stmts.push(env.DB.prepare(`UPDATE videos SET analysis_rev = analysis_rev + 1, status = CASE WHEN input_key IS NULL THEN status ELSE 'analyzing' END, updated_at = ? WHERE id = ?`).bind(t, videoId));
  if (o.resetAllPoints) stmts.push(env.DB.prepare(`UPDATE points SET status = 'pending', result_json = NULL, updated_at = ? WHERE video_id = ?`).bind(t, videoId));
  if (o.carryOverExcept) {
    const ex = o.carryOverExcept;
    const placeholders = ex.map(() => '?').join(',');
    stmts.push(env.DB.prepare(`UPDATE points SET rev = (SELECT analysis_rev FROM videos WHERE id = ?) WHERE video_id = ? AND status != 'pending' AND result_json IS NOT NULL ${ex.length ? `AND id NOT IN (${placeholders})` : ''}`)
      .bind(videoId, videoId, ...ex));
  }
  return stmts;
}

async function notifyServiceCancel(env: Env, jobId: string) {
  try {
    const body = JSON.stringify({ job_id: jobId });
    await fetch(`${mediaServiceUrl(env)}/v1/jobs/${jobId}/cancel`, {
      method: 'POST', body, headers: { 'content-type': 'application/json', 'x-mpc-signature': await signBody(env.SERVICE_SECRET, body) },
    });
  } catch {
    // the service also learns about cancellation from the 409 on its next callback
  }
}

/** Delete source + derived data. A tombstone guarantees late callbacks or queue messages cannot recreate it. */
export async function deleteVideo(env: Env, video: VideoRow) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare('INSERT OR IGNORE INTO deleted_videos (video_id, deleted_at) VALUES (?, ?)').bind(video.id, t),
    env.DB.prepare(`UPDATE videos SET status = 'deleting', updated_at = ? WHERE id = ?`).bind(t, video.id),
    env.DB.prepare(`UPDATE jobs SET status = 'cancelled', lease_token = NULL, updated_at = ? WHERE video_id = ? AND status IN ('queued', 'dispatched', 'running')`).bind(t, video.id),
  ]);
  const running = await env.DB.prepare(`SELECT id FROM jobs WHERE video_id = ? ORDER BY created_at DESC LIMIT 1`).bind(video.id).first<{ id: string }>();
  if (running) await notifyServiceCancel(env, running.id);
  if (!video.media_id) {
    // the original: partners' shared copies read this media, so they go with it
    const copies = (await env.DB.prepare('SELECT * FROM videos WHERE media_id = ?').bind(video.id).all<VideoRow>()).results ?? [];
    for (const c of copies) await deleteVideo(env, c);
    if (video.upload_id) {
      try { await env.MEDIA.resumeMultipartUpload(video.source_key, video.upload_id).abort(); } catch { /* already gone */ }
    }
    await purgePrefix(env, keys.prefix(video.id));
    await onVideoDeleted(env, video.id);
    await onVideoDeletedForReels(env, video.id);
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM reports WHERE video_id = ?').bind(video.id),
    env.DB.prepare('DELETE FROM points WHERE video_id = ?').bind(video.id),
    env.DB.prepare('DELETE FROM upload_parts WHERE video_id = ?').bind(video.id),
    env.DB.prepare('DELETE FROM jobs WHERE video_id = ?').bind(video.id),
    env.DB.prepare('DELETE FROM video_shares WHERE video_id = ?').bind(video.id),
    env.DB.prepare('UPDATE video_shares SET revoked_at = ? WHERE accepted_video_id = ? AND revoked_at IS NULL').bind(t, video.id),
    env.DB.prepare('DELETE FROM videos WHERE id = ?').bind(video.id),
  ]);
  logSafe('video.deleted', { videoId: video.id });
}

export async function purgePrefix(env: Env, prefix: string) {
  let cursor: string | undefined;
  do {
    const list = await env.MEDIA.list({ prefix, cursor, limit: 1000 });
    if (list.objects.length) await env.MEDIA.delete(list.objects.map((o) => o.key));
    cursor = list.truncated ? list.cursor : undefined;
  } while (cursor);
}

// -------------------------------------------------------------------------------------------------
// Signed media delivery (browser) and internal endpoints (media service)

export async function routeMedia(req: Request, env: Env, url: URL): Promise<Response> {
  const mm = /^\/media\/(v_[a-z0-9]+)\/(.+)$/.exec(url.pathname);
  if (!mm || !(await verifyPath(env.URL_SIGNING_SECRET, 'GET', url))) throw new HttpError(403, 'invalid_signature');
  if (await isDeleted(env, mm[1])) throw new HttpError(404, 'not_found');
  return serveObject(req, env, keys.out(mm[1], mm[2]), 'private, max-age=3600');
}

export async function serveObject(req: Request, env: Env, key: string, cache: string): Promise<Response> {
  const range = req.headers.get('range');
  const obj = await env.MEDIA.get(key, range ? { range: req.headers } : {});
  if (!obj) throw new HttpError(404, 'not_found');
  const h = new Headers();
  obj.writeHttpMetadata(h);
  h.set('etag', obj.httpEtag);
  h.set('accept-ranges', 'bytes');
  h.set('cache-control', cache);
  if (!h.get('content-type')) h.set('content-type', guessType(key));
  if (range && obj.range && 'offset' in obj.range) {
    const off = obj.range.offset ?? 0;
    const len = obj.range.length ?? obj.size - off;
    h.set('content-range', `bytes ${off}-${off + len - 1}/${obj.size}`);
    h.set('content-length', String(len));
    return new Response(obj.body, { status: 206, headers: h });
  }
  h.set('content-length', String(obj.size));
  return new Response(obj.body, { headers: h });
}

function guessType(key: string) {
  if (key.endsWith('.mp4')) return 'video/mp4';
  if (key.endsWith('.jpg')) return 'image/jpeg';
  if (key.endsWith('.png')) return 'image/png';
  if (key.endsWith('.json')) return 'application/json';
  return 'application/octet-stream';
}

export async function routeInternal(req: Request, env: Env, url: URL): Promise<Response> {
  const p = url.pathname;
  const forPost = await routePostInternal(req, env, url);
  if (forPost) return forPost;
  const forReel = await routeReelInternal(req, env, url);
  if (forReel) return forReel;
  // source download for the media service (signed GET URL, 6 h)
  let mm = /^\/internal\/media\/(v_[a-z0-9]+)\/source$/.exec(p);
  if (mm && req.method === 'GET') {
    if (!(await verifyPath(env.URL_SIGNING_SECRET, 'GET', url))) throw new HttpError(403, 'invalid_signature');
    if (await isDeleted(env, mm[1])) throw new HttpError(404, 'not_found');
    return serveObject(req, env, keys.source(mm[1]), 'no-store');
  }
  // artifact upload: prefix-scoped signature /internal/upload/{video}/{job}/ ; file path appended
  mm = /^\/internal\/upload\/(v_[a-z0-9]+)\/(j_[a-z0-9]+)\/(.+)$/.exec(p);
  if (mm && req.method === 'PUT') {
    const prefixUrl = new URL(url.toString());
    prefixUrl.pathname = `/internal/upload/${mm[1]}/${mm[2]}/`;
    if (!(await verifyPath(env.URL_SIGNING_SECRET, 'PUT', prefixUrl))) throw new HttpError(403, 'invalid_signature');
    const rel = mm[3];
    if (rel.includes('..') || !/^[a-z0-9_./-]+$/i.test(rel)) throw new HttpError(400, 'bad_path');
    const job = await env.DB.prepare('SELECT status FROM jobs WHERE id = ? AND video_id = ?').bind(mm[2], mm[1]).first<{ status: string }>();
    if (!job || job.status === 'cancelled' || (await isDeleted(env, mm[1]))) throw new HttpError(409, 'job_inactive');
    await env.MEDIA.put(keys.out(mm[1], rel), req.body, { httpMetadata: { contentType: req.headers.get('content-type') ?? guessType(rel) } });
    return json({ ok: true });
  }
  mm = /^\/internal\/jobs\/(j_[a-z0-9]+)\/(progress|complete|fail)$/.exec(p);
  if (mm && req.method === 'POST') {
    const raw = await req.text();
    if (!(await verifyBody(env.SERVICE_SECRET, req.headers.get('x-mpc-signature'), raw))) throw new HttpError(401, 'bad_signature');
    return handleJobCallback(env, mm[1], mm[2], JSON.parse(raw));
  }
  throw new HttpError(404, 'not_found');
}
