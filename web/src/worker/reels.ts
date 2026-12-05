// "סרטון התדמית שלי": a member's highlight reel on their profile.
//
// One row per member holds the draft (sources, the edit, the render in flight, the last finished render) and,
// separately, the published render. Every render writes under its own token (reels/<id>/r-<token>/), so
// re-editing never touches what other members are watching, and a callback from an older run finds a token
// that is no longer current and is dropped. Other members only ever get the published render: sources,
// drafts and the analyses behind them stay behind the owner check.
import { z } from 'zod';
import type { Session } from './auth';
import type { Env } from './env';
import { purgePrefix, serveObject } from './api';
import { mediaServiceUrl, keys as videoKeys, type InputHeader } from './jobs';
import { HttpError, json, logSafe, newId, now, randomToken, readJson, signBody, signPath, verifyBody, verifyPath } from './lib';
import { canSeeSql } from './social';
import { checkSegments, REEL, reelCandidates, type ReelCandidate, type ReelSegment } from '../shared/reel';
import type { Identity } from '../shared/coach/types';

const MAX_UPLOAD = 300 * 1024 * 1024;
const PART_SIZE = 16 * 1024 * 1024;
const MAX_ATTEMPTS = 4;
const TYPES = ['video/mp4', 'video/quicktime', 'video/x-m4v', 'video/mov'];
export const BRAND = 'VolleyAlley';

export const rkeys = {
  prefix: (id: string) => `reels/${id}/`,
  source: (id: string, src: string) => `reels/${id}/src/${src}`,
  render: (id: string, token: string) => `reels/${id}/r-${token}/`,
  file: (id: string, token: string, name: string) => `reels/${id}/r-${token}/${name}`,
};

interface ReelRow {
  id: string; user_id: string; status: 'empty' | 'queued' | 'rendering' | 'ready' | 'failed'; status_detail: string | null; mute: number;
  segments_json: string | null; edit_rev: number; job_token: string | null; job_rev: number | null; attempts: number; dispatched_at: number | null;
  draft_token: string | null; draft_rev: number | null; draft_duration: number | null; draft_width: number | null; draft_height: number | null; draft_segments_json: string | null;
  pub_token: string | null; pub_duration: number | null; pub_width: number | null; pub_height: number | null; published_at: number | null;
  created_at: number; updated_at: number;
}
interface SourceRow {
  id: string; reel_id: string; kind: 'video' | 'upload'; video_id: string | null; title: string; status: 'uploading' | 'ready';
  upload_id: string | null; part_size: number | null; size_bytes: number | null; duration: number | null; has_audio: number | null; candidates_json: string | null; created_at: number;
}

const Seg = z.object({ sourceId: z.string().regex(/^rs_[a-z0-9]+$/), start: z.number().min(0).max(6 * 3600), end: z.number().min(0).max(6 * 3600) });
const Render = z.object({ auto: z.boolean().default(false), segments: z.array(Seg).max(REEL.maxSegments).optional(), mute: z.boolean().optional() });

const reelOf = (env: Env, uid: string) => env.DB.prepare('SELECT * FROM reels WHERE user_id = ?').bind(uid).first<ReelRow>();
const sourcesOf = async (env: Env, reelId: string) =>
  (await env.DB.prepare('SELECT * FROM reel_sources WHERE reel_id = ? ORDER BY created_at, id').bind(reelId).all<SourceRow>()).results ?? [];

async function ensureReel(env: Env, uid: string): Promise<ReelRow> {
  const t = now();
  await env.DB.prepare(`INSERT INTO reels (id, user_id, created_at, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT (user_id) DO NOTHING`).bind(newId('r_'), uid, t, t).run();
  return (await reelOf(env, uid))!;
}

/** Remove a render nobody points at any more. */
async function dropRender(env: Env, reelId: string, token: string | null, keep: (string | null)[]) {
  if (token && !keep.includes(token)) await purgePrefix(env, rkeys.render(reelId, token));
}

/** What other members may watch on this member's profile, as links issued to this viewer; null when there is nothing for them. */
export async function publishedReelFor(env: Env, ownerId: string, viewer: string) {
  const r = await env.DB.prepare('SELECT id, pub_token, pub_duration, pub_width, pub_height, published_at FROM reels WHERE user_id = ? AND pub_token IS NOT NULL').bind(ownerId)
    .first<Pick<ReelRow, 'id' | 'pub_token' | 'pub_duration' | 'pub_width' | 'pub_height' | 'published_at'>>();
  if (!r) return null;
  const scope = ownerId === viewer ? 'a' : viewer;
  const url = (name: string) => signPath(env.URL_SIGNING_SECRET, 'GET', `/rm/${r.id}/${scope}/${r.pub_token}/${name}`, 3600);
  return { videoUrl: await url('reel.mp4'), posterUrl: await url('poster.jpg'), duration: r.pub_duration, width: r.pub_width, height: r.pub_height, publishedAt: r.published_at };
}

async function view(env: Env, reel: ReelRow) {
  const sources = await sourcesOf(env, reel.id);
  const vids = sources.filter((s) => s.video_id).map((s) => s.video_id!);
  const idRows = vids.length ? (await env.DB.prepare(`SELECT id, identity_json IS NOT NULL AS has_id FROM videos WHERE id IN (${vids.map(() => '?').join(',')})`).bind(...vids).all<{ id: string; has_id: number }>()).results ?? [] : [];
  const url = (token: string, name: string) => signPath(env.URL_SIGNING_SECRET, 'GET', `/rm/${reel.id}/a/${token}/${name}`, 3600);
  const parse = (s: string | null) => (s ? (JSON.parse(s) as ReelSegment[]) : null);
  return {
    status: reel.status, statusDetail: reel.status_detail, mute: !!reel.mute, segments: parse(reel.segments_json), limits: REEL,
    sources: sources.map((s) => ({
      id: s.id, kind: s.kind, videoId: s.video_id, title: s.title, status: s.status, duration: s.duration, hasAudio: s.has_audio === null ? null : !!s.has_audio,
      identified: s.kind === 'video' ? !!idRows.find((v) => v.id === s.video_id)?.has_id : null,
      candidates: s.candidates_json ? (JSON.parse(s.candidates_json) as ReelCandidate[]) : [],
    })),
    draft: reel.draft_token ? {
      token: reel.draft_token, videoUrl: await url(reel.draft_token, 'reel.mp4'), posterUrl: await url(reel.draft_token, 'poster.jpg'),
      duration: reel.draft_duration, width: reel.draft_width, height: reel.draft_height, segments: parse(reel.draft_segments_json) ?? [],
      // the finished render is older than the edit on screen
      stale: reel.draft_rev !== reel.edit_rev, published: reel.draft_token === reel.pub_token,
    } : null,
    published: reel.pub_token ? {
      token: reel.pub_token, videoUrl: await url(reel.pub_token, 'reel.mp4'), posterUrl: await url(reel.pub_token, 'poster.jpg'),
      duration: reel.pub_duration, publishedAt: reel.published_at,
    } : null,
  };
}

/** Candidate excerpts of one analysed video, from what its analysis already stored. */
async function candidatesFor(env: Env, videoId: string, uid: string): Promise<{ candidates: ReelCandidate[] } | null> {
  const v = await env.DB.prepare(`SELECT id, duration, identity_json, playback_key FROM videos WHERE id = ? AND user_id = ? AND media_id IS NULL AND status != 'deleting'`).bind(videoId, uid)
    .first<{ id: string; duration: number | null; identity_json: string | null; playback_key: string | null }>();
  if (!v || !v.playback_key) return null;
  const pts = (await env.DB.prepare('SELECT start_s, end_s, source, play_json FROM points WHERE video_id = ? ORDER BY start_s').bind(videoId).all<{ start_s: number; end_s: number; source: 'auto' | 'user'; play_json: string | null }>()).results ?? [];
  let header: InputHeader | null = null;
  try { header = ((await (await env.MEDIA.get(videoKeys.out(videoId, 'input.json')))?.json()) as InputHeader | undefined) ?? null; } catch { header = null; }
  const duration = v.duration ?? header?.video.duration ?? null;
  if (!duration) return { candidates: [] };
  const me = v.identity_json ? (JSON.parse(v.identity_json) as Identity).me : null;
  const points = pts.map((p) => ({ start: p.start_s, end: p.end_s, source: p.source, status: p.play_json ? (JSON.parse(p.play_json).status as string) : null }));
  return { candidates: reelCandidates(duration, points, header?.timeline ?? [], header?.tracks ?? [], me) };
}

async function enqueue(env: Env, reelId: string) { await env.JOBS.send({ type: 'reel', reelId }); }

/** Hand the draft to the media service. 'retry' when it is busy or cannot be reached. */
export async function dispatchReel(env: Env, reelId: string): Promise<'ack' | 'retry'> {
  const reel = await env.DB.prepare('SELECT * FROM reels WHERE id = ?').bind(reelId).first<ReelRow>();
  if (!reel || (reel.status !== 'queued' && reel.status !== 'rendering')) return 'ack';
  if (reel.dispatched_at && now() - reel.dispatched_at < 60_000) return 'ack'; // a run was handed over a moment ago
  if (reel.attempts >= MAX_ATTEMPTS) {
    await env.DB.prepare(`UPDATE reels SET status = 'failed', status_detail = 'service_unavailable', updated_at = ? WHERE id = ? AND status IN ('queued', 'rendering')`).bind(now(), reelId).run();
    return 'ack';
  }
  const owner = await env.DB.prepare('SELECT IFNULL(display_name, username) AS name FROM users WHERE id = ?').bind(reel.user_id).first<{ name: string | null }>();
  const base = env.PUBLIC_BASE_URL.replace(/\/$/, '');
  const all = (await sourcesOf(env, reel.id)).filter((s) => s.status === 'ready');
  const sources: { id: string; url: string; analysed: boolean; candidates: ReelCandidate[] }[] = [];
  for (const s of all) {
    if (s.kind === 'video') {
      const c = s.video_id ? await candidatesFor(env, s.video_id, reel.user_id) : null;
      if (!c) continue; // the analysis was deleted since
      sources.push({ id: s.id, analysed: true, candidates: c.candidates, url: base + (await signPath(env.URL_SIGNING_SECRET, 'GET', `/media/${s.video_id}/playback.mp4`, 2 * 3600)) });
    } else sources.push({ id: s.id, analysed: false, candidates: [], url: base + (await signPath(env.URL_SIGNING_SECRET, 'GET', `/internal/reels/${reel.id}/src/${s.id}`, 2 * 3600)) });
  }
  const wanted = reel.segments_json ? (JSON.parse(reel.segments_json) as ReelSegment[]).filter((g) => sources.some((s) => s.id === g.sourceId)) : null;
  if (!sources.length || (wanted && !wanted.length)) {
    await env.DB.prepare(`UPDATE reels SET status = 'failed', status_detail = 'no_sources', updated_at = ? WHERE id = ?`).bind(now(), reelId).run();
    return 'ack';
  }
  const token = randomToken(12);
  const body = JSON.stringify({
    reel_id: reel.id, token, title: owner?.name ?? '', brand: BRAND, mute: !!reel.mute, target: REEL.target, max_seconds: REEL.maxSeconds,
    sources, segments: wanted ? wanted.map((g) => ({ source: g.sourceId, start: g.start, end: g.end })) : null,
    upload_url: base + (await signPath(env.URL_SIGNING_SECRET, 'PUT', `/internal/reels/${reel.id}/${token}/`, 2 * 3600)),
    callback_url: `${base}/internal/reels/${reel.id}/done`,
  });
  // the previous run's token stops being accepted here; whatever it already uploaded is removed
  await env.DB.prepare('UPDATE reels SET job_token = ?, job_rev = edit_rev, attempts = attempts + 1, dispatched_at = ?, updated_at = ? WHERE id = ?').bind(token, now(), now(), reelId).run();
  await dropRender(env, reel.id, reel.job_token, [reel.draft_token, reel.pub_token]);
  try {
    const r = await fetch(`${mediaServiceUrl(env)}/v1/reels`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-mpc-signature': await signBody(env.SERVICE_SECRET, body) } });
    if (r.status === 202) {
      await env.DB.prepare(`UPDATE reels SET status = 'rendering', updated_at = ? WHERE id = ? AND job_token = ? AND status = 'queued'`).bind(now(), reelId, token).run();
      return 'ack';
    }
    logSafe('reel.dispatch_refused', { reelId, status: r.status });
  } catch {
    logSafe('reel.dispatch_unreachable', { reelId });
  }
  await env.DB.prepare('UPDATE reels SET dispatched_at = NULL WHERE id = ? AND job_token = ?').bind(reelId, token).run();
  return 'retry';
}

/** Cron: renders that never started or went quiet are handed over again; abandoned uploads are dropped. */
export async function sweepReels(env: Env) {
  const t = now();
  const stuck = (await env.DB.prepare(`SELECT id FROM reels WHERE status IN ('queued', 'rendering') AND (dispatched_at IS NULL OR dispatched_at < ?) AND updated_at < ? LIMIT 10`).bind(t - 20 * 60_000, t - 2 * 60_000).all<{ id: string }>()).results ?? [];
  for (const r of stuck) {
    await env.DB.prepare(`UPDATE reels SET status = 'queued', dispatched_at = NULL WHERE id = ?`).bind(r.id).run();
    await enqueue(env, r.id);
  }
  const dead = (await env.DB.prepare(`SELECT * FROM reel_sources WHERE status = 'uploading' AND created_at < ? LIMIT 10`).bind(t - 24 * 3600_000).all<SourceRow>()).results ?? [];
  for (const s of dead) await dropSource(env, s);
}

async function dropSource(env: Env, s: SourceRow) {
  if (s.upload_id) { try { await env.MEDIA.resumeMultipartUpload(rkeys.source(s.reel_id, s.id), s.upload_id).abort(); } catch { /* already gone */ } }
  if (s.kind === 'upload') await env.MEDIA.delete(rkeys.source(s.reel_id, s.id));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM reel_parts WHERE source_id = ?').bind(s.id),
    env.DB.prepare('DELETE FROM reel_sources WHERE id = ?').bind(s.id),
  ]);
}

/** A source left the draft: excerpts cut from it leave the edit too. */
async function forgetSegmentsOf(env: Env, reel: ReelRow, sourceId: string) {
  if (!reel.segments_json) return;
  const left = (JSON.parse(reel.segments_json) as ReelSegment[]).filter((g) => g.sourceId !== sourceId);
  await env.DB.prepare('UPDATE reels SET segments_json = ?, edit_rev = edit_rev + 1, updated_at = ? WHERE id = ?').bind(left.length ? JSON.stringify(left) : null, now(), reel.id).run();
}

/** An analysis was deleted: it stops being a source. A reel already rendered from it is the owner's own copy and stays. */
export async function onVideoDeletedForReels(env: Env, videoId: string) {
  const rows = (await env.DB.prepare('SELECT s.* FROM reel_sources s WHERE s.video_id = ?').bind(videoId).all<SourceRow>()).results ?? [];
  for (const s of rows) {
    const reel = await env.DB.prepare('SELECT * FROM reels WHERE id = ?').bind(s.reel_id).first<ReelRow>();
    await dropSource(env, s);
    if (reel) await forgetSegmentsOf(env, reel, s.id);
  }
}

/** Account deletion: nothing of the reel stays, and it becomes unreachable before the objects are removed. */
export async function deleteReelOf(env: Env, uid: string) {
  const reel = await reelOf(env, uid);
  if (!reel) return;
  await env.DB.prepare(`UPDATE reels SET pub_token = NULL, draft_token = NULL, job_token = NULL, status = 'empty' WHERE id = ?`).bind(reel.id).run();
  for (const s of await sourcesOf(env, reel.id)) await dropSource(env, s);
  await purgePrefix(env, rkeys.prefix(reel.id));
  await env.DB.prepare('DELETE FROM reels WHERE id = ?').bind(reel.id).run();
}

export async function routeReels(req: Request, env: Env, p: string, m: string, s: Session): Promise<Response | null> {
  if (!/^\/api\/reel(\/|$)/.test(p)) return null;
  if (!s.account) throw new HttpError(403, 'account_required');
  const uid = s.userId;
  const t = now();
  const fresh = async (status = 200) => json({ reel: await view(env, (await reelOf(env, uid))!) }, status);

  if (p === '/api/reel' && m === 'GET') {
    const reel = await reelOf(env, uid);
    return json({ reel: reel ? await view(env, reel) : null });
  }
  // the owner's own analysed uploads that can feed a reel (a copy shared by a doubles partner is not theirs to publish)
  if (p === '/api/reel/videos' && m === 'GET') {
    const rows = (await env.DB.prepare(`SELECT v.id, v.title, v.duration, v.created_at, v.identity_json IS NOT NULL AS identified,
        (SELECT COUNT(*) FROM points pt WHERE pt.video_id = v.id) AS points
        FROM videos v WHERE v.user_id = ? AND v.media_id IS NULL AND v.playback_key IS NOT NULL AND v.status NOT IN ('uploading', 'deleting') ORDER BY v.created_at DESC LIMIT 60`).bind(uid).all<any>()).results ?? [];
    return json({ videos: rows.map((v) => ({ id: v.id, title: v.title, duration: v.duration, createdAt: v.created_at, identified: !!v.identified, points: v.points })) });
  }

  if (p === '/api/reel/sources' && m === 'POST') {
    const b = z.object({ videoIds: z.array(z.string().regex(/^v_[a-z0-9]+$/)).min(1).max(REEL.maxSources) }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    const reel = await ensureReel(env, uid);
    const have = await sourcesOf(env, reel.id);
    const ids = [...new Set(b.data.videoIds)].filter((id) => !have.some((h) => h.video_id === id));
    if (have.length + ids.length > REEL.maxSources) throw new HttpError(400, 'too_many_sources');
    for (const id of ids) {
      const v = await env.DB.prepare(`SELECT id, title, duration FROM videos WHERE id = ? AND user_id = ? AND media_id IS NULL AND playback_key IS NOT NULL AND status != 'deleting'`).bind(id, uid).first<{ id: string; title: string; duration: number | null }>();
      if (!v) throw new HttpError(404, 'video_not_found');
      await env.DB.prepare(`INSERT INTO reel_sources (id, reel_id, kind, video_id, title, status, duration, created_at) VALUES (?, ?, 'video', ?, ?, 'ready', ?, ?)`).bind(newId('rs_'), reel.id, v.id, v.title, v.duration, now()).run();
    }
    return fresh(201);
  }
  if (p === '/api/reel/sources/upload' && m === 'POST') {
    const b = z.object({ filename: z.string().min(1).max(200), size: z.number().int().positive(), contentType: z.string().max(100).default('video/mp4') }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    const d = b.data;
    if (d.size > MAX_UPLOAD) throw new HttpError(413, 'file_too_large');
    const ext = d.filename.toLowerCase().split('.').pop() ?? '';
    if (!TYPES.includes(d.contentType.toLowerCase()) && !['mp4', 'mov', 'm4v'].includes(ext)) throw new HttpError(415, 'unsupported_type');
    const reel = await ensureReel(env, uid);
    if ((await sourcesOf(env, reel.id)).length >= REEL.maxSources) throw new HttpError(400, 'too_many_sources');
    const id = newId('rs_');
    const mpu = await env.MEDIA.createMultipartUpload(rkeys.source(reel.id, id), { httpMetadata: { contentType: d.contentType || 'video/mp4' } });
    await env.DB.prepare(`INSERT INTO reel_sources (id, reel_id, kind, title, status, upload_id, part_size, size_bytes, content_type, created_at) VALUES (?, ?, 'upload', ?, 'uploading', ?, ?, ?, ?, ?)`)
      .bind(id, reel.id, d.filename.replace(/\.[^.]+$/, '').slice(0, 80), mpu.uploadId, PART_SIZE, d.size, d.contentType, t).run();
    return json({ id, partSize: PART_SIZE, parts: Math.ceil(d.size / PART_SIZE) }, 201);
  }

  const sm = /^\/api\/reel\/sources\/(rs_[a-z0-9]+)(\/.*)?$/.exec(p);
  if (sm) {
    const src = await env.DB.prepare('SELECT s.* FROM reel_sources s JOIN reels r ON r.id = s.reel_id WHERE s.id = ? AND r.user_id = ?').bind(sm[1], uid).first<SourceRow>();
    if (!src) throw new HttpError(404, 'not_found');
    const sub = sm[2] ?? '';
    const part = /^\/parts\/(\d+)$/.exec(sub);
    if (part && m === 'PUT') {
      if (src.status !== 'uploading' || !src.upload_id) throw new HttpError(409, 'not_uploading');
      const n = Number(part[1]);
      const total = Math.ceil(src.size_bytes! / src.part_size!);
      if (n < 1 || n > total) throw new HttpError(400, 'bad_part_number');
      const expected = n < total ? src.part_size! : src.size_bytes! - src.part_size! * (total - 1);
      const len = Number(req.headers.get('content-length') ?? -1);
      if (len !== expected || !req.body) throw new HttpError(400, 'bad_part_size');
      const up = await env.MEDIA.resumeMultipartUpload(rkeys.source(src.reel_id, src.id), src.upload_id).uploadPart(n, req.body);
      await env.DB.prepare(`INSERT INTO reel_parts (source_id, part_number, etag, size_bytes) VALUES (?, ?, ?, ?) ON CONFLICT (source_id, part_number) DO UPDATE SET etag = excluded.etag, size_bytes = excluded.size_bytes`).bind(src.id, n, up.etag, len).run();
      return json({ part: n, ok: true });
    }
    if (sub === '/upload' && m === 'GET') {
      const parts = (await env.DB.prepare('SELECT part_number FROM reel_parts WHERE source_id = ? ORDER BY part_number').bind(src.id).all<{ part_number: number }>()).results ?? [];
      return json({ status: src.status, uploadedParts: parts.map((x) => x.part_number) });
    }
    if (sub === '/complete' && m === 'POST') {
      if (src.status !== 'uploading') return json({ status: src.status });
      const total = Math.ceil(src.size_bytes! / src.part_size!);
      const parts = (await env.DB.prepare('SELECT part_number, etag FROM reel_parts WHERE source_id = ? ORDER BY part_number').bind(src.id).all<{ part_number: number; etag: string }>()).results ?? [];
      if (parts.length !== total) throw new HttpError(409, 'parts_missing');
      await env.MEDIA.resumeMultipartUpload(rkeys.source(src.reel_id, src.id), src.upload_id!).complete(parts.map((x) => ({ partNumber: x.part_number, etag: x.etag })));
      await env.DB.batch([
        env.DB.prepare(`UPDATE reel_sources SET status = 'ready', upload_id = NULL WHERE id = ?`).bind(src.id),
        env.DB.prepare('DELETE FROM reel_parts WHERE source_id = ?').bind(src.id),
      ]);
      return json({ status: 'ready' });
    }
    if (sub === '' && m === 'DELETE') {
      const reel = (await reelOf(env, uid))!;
      await dropSource(env, src);
      await forgetSegmentsOf(env, reel, src.id);
      return fresh();
    }
    throw new HttpError(404, 'not_found');
  }

  const reel = await reelOf(env, uid);
  if (!reel) throw new HttpError(404, 'not_found');

  // The edit is saved first; only then is the render handed over. Closing the page changes nothing: the
  // queue and the cron sweep carry it to the end, and GET /api/reel shows where it stands.
  if (p === '/api/reel/render' && m === 'POST') {
    const b = Render.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request', b.error.issues[0].path.join('.'));
    const sources = await sourcesOf(env, reel.id);
    const ready = sources.filter((x) => x.status === 'ready');
    if (!ready.length) throw new HttpError(409, 'no_sources');
    if (sources.some((x) => x.status === 'uploading')) throw new HttpError(409, 'upload_in_progress');
    let segs: ReelSegment[] | null = null;
    if (!b.data.auto) {
      segs = b.data.segments ?? (reel.segments_json ? (JSON.parse(reel.segments_json) as ReelSegment[]) : null);
      if (segs) {
        const err = checkSegments(segs, new Map(ready.map((x) => [x.id, { duration: x.duration }])));
        if (err) throw new HttpError(400, err);
        segs = segs.map((g) => ({ sourceId: g.sourceId, start: +g.start.toFixed(2), end: +g.end.toFixed(2) }));
      }
    }
    if (reel.edit_rev > 500) throw new HttpError(429, 'too_many_renders');
    await env.DB.prepare(`UPDATE reels SET segments_json = ?, mute = ?, edit_rev = edit_rev + 1, status = 'queued', status_detail = NULL, attempts = 0, dispatched_at = NULL, updated_at = ? WHERE id = ?`)
      .bind(segs ? JSON.stringify(segs) : null, (b.data.mute ?? !!reel.mute) ? 1 : 0, t, reel.id).run();
    await enqueue(env, reel.id);
    return fresh(202);
  }
  if (p === '/api/reel/retry' && m === 'POST') {
    if (reel.status !== 'failed') throw new HttpError(409, 'not_failed');
    await env.DB.prepare(`UPDATE reels SET status = 'queued', status_detail = NULL, attempts = 0, dispatched_at = NULL, updated_at = ? WHERE id = ?`).bind(t, reel.id).run();
    await enqueue(env, reel.id);
    return fresh(202);
  }
  if (p === '/api/reel/publish' && m === 'POST') {
    const b = (await readJson(req)) as { confirmRights?: unknown; token?: unknown };
    if (b.confirmRights !== true) throw new HttpError(400, 'rights_not_confirmed');
    // the owner publishes the render they have just watched, named by its token: never "whatever is newest"
    if (!reel.draft_token || b.token !== reel.draft_token || !reel.draft_duration) throw new HttpError(409, 'not_ready');
    if (!(await env.MEDIA.head(rkeys.file(reel.id, reel.draft_token, 'reel.mp4')))) throw new HttpError(409, 'not_ready');
    await env.DB.prepare(`UPDATE reels SET pub_token = draft_token, pub_duration = draft_duration, pub_width = draft_width, pub_height = draft_height, published_at = ?, rights_confirmed_at = ?, updated_at = ? WHERE id = ? AND draft_token = ?`)
      .bind(t, t, t, reel.id, reel.draft_token).run();
    await dropRender(env, reel.id, reel.pub_token, [reel.draft_token, reel.job_token]);
    logSafe('reel.published', { reelId: reel.id });
    return fresh();
  }
  if (p === '/api/reel/unpublish' && m === 'POST') {
    // unreachable first, then removed; the draft (and a render the owner may publish again) stays
    await env.DB.prepare('UPDATE reels SET pub_token = NULL, pub_duration = NULL, published_at = NULL, updated_at = ? WHERE id = ?').bind(t, reel.id).run();
    await dropRender(env, reel.id, reel.pub_token, [reel.draft_token, reel.job_token]);
    return fresh();
  }
  if (p === '/api/reel/draft' && m === 'DELETE') {
    await env.DB.prepare(`UPDATE reels SET status = 'empty', status_detail = NULL, segments_json = NULL, edit_rev = edit_rev + 1, job_token = NULL, draft_token = NULL, draft_rev = NULL, draft_duration = NULL, draft_segments_json = NULL, attempts = 0, dispatched_at = NULL, updated_at = ? WHERE id = ?`).bind(t, reel.id).run();
    for (const src of await sourcesOf(env, reel.id)) await dropSource(env, src);
    await dropRender(env, reel.id, reel.draft_token, [reel.pub_token]);
    await dropRender(env, reel.id, reel.job_token, [reel.pub_token, reel.draft_token]);
    return fresh();
  }
  throw new HttpError(404, 'not_found');
}

/**
 * /rm/<reel>/<viewer>/<token>/reel.mp4: the published render, for the member the link was issued to, if they may
 * still watch it at this moment. /rm/<reel>/a/<token>/...: issued to the owner (draft preview or their own published reel).
 */
export async function routeReelMedia(req: Request, env: Env, url: URL): Promise<Response> {
  const mm = /^\/rm\/(r_[a-z0-9]+)\/(a|u_[a-z0-9]+)\/([\w-]{6,40})\/(reel\.mp4|poster\.jpg)$/.exec(url.pathname);
  if (!mm || req.method !== 'GET' || !(await verifyPath(env.URL_SIGNING_SECRET, 'GET', url))) throw new HttpError(403, 'invalid_signature');
  const [, reelId, who, token, name] = mm;
  if (who === 'a') {
    if (!(await env.DB.prepare('SELECT 1 FROM reels WHERE id = ?1 AND (draft_token = ?2 OR pub_token = ?2)').bind(reelId, token).first())) throw new HttpError(404, 'not_found');
  } else {
    // The signature only proves this viewer was once given the link. For every request and every byte range the
    // answer is decided again: this is still the published render, the viewer still has a live session, nobody
    // blocked anybody, and a private owner still has them as an approved follower.
    const ok = await env.DB.prepare(`SELECT 1 FROM reels p JOIN users u ON u.id = p.user_id WHERE p.id = ?2 AND p.pub_token = ?3 AND u.deleted_at IS NULL AND ${canSeeSql('?1')}
        AND EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = ?1 AND s.expires_at > ?4)`).bind(who, reelId, token, now()).first();
    if (!ok) throw new HttpError(404, 'not_found');
  }
  return serveObject(req, env, rkeys.file(reelId, token, name), 'private, no-store');
}

interface Done {
  token: string; ok: boolean; duration?: number; width?: number; height?: number; error?: string; retryable?: boolean;
  segments?: { source: string; start: number; end: number; uncertain?: boolean; why?: string }[];
  sources?: { id: string; duration?: number; has_audio?: boolean; candidates?: ReelCandidate[] }[];
}

/** Media-service side: read an uploaded source, upload the render, report the result. */
export async function routeReelInternal(req: Request, env: Env, url: URL): Promise<Response | null> {
  const p = url.pathname;
  let mm = /^\/internal\/reels\/(r_[a-z0-9]+)\/src\/(rs_[a-z0-9]+)$/.exec(p);
  if (mm && req.method === 'GET') {
    if (!(await verifyPath(env.URL_SIGNING_SECRET, 'GET', url))) throw new HttpError(403, 'invalid_signature');
    return serveObject(req, env, rkeys.source(mm[1], mm[2]), 'no-store');
  }
  mm = /^\/internal\/reels\/(r_[a-z0-9]+)\/([\w-]+)\/(reel\.mp4|poster\.jpg)$/.exec(p);
  if (mm && req.method === 'PUT') {
    const prefix = new URL(url.toString());
    prefix.pathname = `/internal/reels/${mm[1]}/${mm[2]}/`;
    if (!(await verifyPath(env.URL_SIGNING_SECRET, 'PUT', prefix))) throw new HttpError(403, 'invalid_signature');
    const r = await env.DB.prepare('SELECT status, job_token FROM reels WHERE id = ?').bind(mm[1]).first<{ status: string; job_token: string | null }>();
    if (!r || (r.status !== 'queued' && r.status !== 'rendering') || r.job_token !== mm[2]) throw new HttpError(409, 'job_inactive');
    await env.MEDIA.put(rkeys.file(mm[1], mm[2], mm[3]), req.body, { httpMetadata: { contentType: mm[3].endsWith('.mp4') ? 'video/mp4' : 'image/jpeg' } });
    return json({ ok: true });
  }
  mm = /^\/internal\/reels\/(r_[a-z0-9]+)\/done$/.exec(p);
  if (mm && req.method === 'POST') {
    const raw = await req.text();
    if (!(await verifyBody(env.SERVICE_SECRET, req.headers.get('x-mpc-signature'), raw))) throw new HttpError(401, 'bad_signature');
    const b = JSON.parse(raw) as Done;
    const t = now();
    const cur = await env.DB.prepare('SELECT * FROM reels WHERE id = ?').bind(mm[1]).first<ReelRow>();
    // a callback of an older run, a repeated callback, or a reel that was reset meanwhile: nothing changes
    if (!cur || (cur.status !== 'queued' && cur.status !== 'rendering') || cur.job_token !== b.token) return json({ ok: true, ignored: true });
    if (b.ok) {
      const d = Number(b.duration);
      if (!(d > 0 && d <= REEL.maxSeconds + 6) || !(await env.MEDIA.head(rkeys.file(cur.id, b.token, 'reel.mp4')))) throw new HttpError(400, 'bad_reel');
      const known = new Set((await sourcesOf(env, cur.id)).map((s) => s.id));
      const segs: ReelSegment[] = (b.segments ?? []).filter((g) => known.has(g.source)).map((g) => ({ sourceId: g.source, start: g.start, end: g.end, uncertain: !!g.uncertain, why: g.why }));
      const r = await env.DB.prepare(`UPDATE reels SET status = 'ready', status_detail = NULL, draft_token = ?1, draft_rev = job_rev, draft_duration = ?2, draft_width = ?3, draft_height = ?4, draft_segments_json = ?5,
          segments_json = CASE WHEN segments_json IS NULL THEN ?5 ELSE segments_json END, updated_at = ?6 WHERE id = ?7 AND job_token = ?1 AND status IN ('queued', 'rendering')`)
        .bind(b.token, d, b.width ?? null, b.height ?? null, JSON.stringify(segs), t, cur.id).run();
      if (r.meta.changes) {
        await dropRender(env, cur.id, cur.draft_token, [b.token, cur.pub_token]);
        for (const s of b.sources ?? []) {
          if (!known.has(s.id)) continue;
          await env.DB.prepare('UPDATE reel_sources SET duration = IFNULL(?, duration), has_audio = ?, candidates_json = IFNULL(?, candidates_json) WHERE id = ?')
            .bind(s.duration ?? null, s.has_audio === undefined ? null : s.has_audio ? 1 : 0, s.candidates?.length ? JSON.stringify(s.candidates.slice(0, 12)) : null, s.id).run();
        }
      }
    } else if (b.retryable) {
      await env.DB.prepare(`UPDATE reels SET status = 'queued', dispatched_at = NULL, updated_at = ? WHERE id = ? AND job_token = ?`).bind(t - 3 * 60_000, cur.id, b.token).run();
    } else {
      await env.DB.prepare(`UPDATE reels SET status = 'failed', status_detail = ?, updated_at = ? WHERE id = ? AND job_token = ?`).bind(String(b.error ?? 'failed').slice(0, 200), t, cur.id, b.token).run();
    }
    return json({ ok: true });
  }
  return null;
}
