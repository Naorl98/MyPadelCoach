// Community feed: posts with their own trimmed clip, likes, comments, timestamped feedback, reports.
//
// A post never serves the private analysis media. The media service cuts the chosen segment into a
// separate object (posts/<id>/clip.mp4), and only that object is reachable through the post. Every
// playback request re-checks that the post is still published, so unpublishing cuts access at once.
import { listingVisible } from './market';
import { avatarUrl, canSeeSql } from './social';
import { z } from 'zod';
import type { Session } from './auth';
import type { Env } from './env';
import { purgePrefix, serveObject } from './api';
import { mediaServiceUrl, VideoRow } from './jobs';
import { HttpError, json, logSafe, newId, now, randomToken, readJson, signBody, signPath, verifyBody, verifyPath } from './lib';
import type { Finding } from '../shared/coach/types';

export const CLIP_MIN_S = 2;
export const CLIP_MAX_S = 60;
const MAX_FEED_UPLOAD = 300 * 1024 * 1024;
const PART_SIZE = 16 * 1024 * 1024;
const PAGE = 8;
const MAX_ATTEMPTS = 4;
const TYPES = ['video/mp4', 'video/quicktime', 'video/x-m4v', 'video/mov'];

export const pkeys = {
  prefix: (id: string) => `posts/${id}/`,
  source: (id: string) => `posts/${id}/source`,
  file: (id: string, name: string) => `posts/${id}/${name}`,
};

interface PostRow {
  id: string; user_id: string; origin: 'upload' | 'analysis'; video_id: string | null; start_s: number; end_s: number; duration: number | null;
  width: number | null; height: number | null; caption: string; court_id: string | null; findings_json: string;
  status: 'uploading' | 'processing' | 'draft' | 'published' | 'unpublished' | 'failed'; status_detail: string | null;
  upload_id: string | null; part_size: number | null; size_bytes: number | null; job_token: string | null; attempts: number; dispatched_at: number | null;
  created_at: number; updated_at: number; published_at: number | null;
}

const Range = { start: z.number().min(0).max(6 * 3600), end: z.number().min(0).max(6 * 3600) };
const Meta = { caption: z.string().trim().max(500).default(''), courtId: z.string().max(40).nullable().default(null) };
const Create = z.discriminatedUnion('origin', [
  z.object({ origin: z.literal('upload'), filename: z.string().min(1).max(200), size: z.number().int().positive(), contentType: z.string().max(100).default('video/mp4'), ...Range, ...Meta }),
  z.object({ origin: z.literal('analysis'), videoId: z.string().regex(/^v_[a-z0-9]+$/), findingIds: z.array(z.string().max(80)).max(6).default([]), ...Range, ...Meta }),
]);
const Patch = z.object({ caption: z.string().trim().max(500).optional(), courtId: z.string().max(40).nullable().optional() });
const NewComment = z.object({
  body: z.string().trim().min(1).max(500), parentId: z.string().regex(/^k_[a-z0-9]+$/).nullable().default(null),
  kind: z.enum(['comment', 'feedback']).default('comment'), atS: z.number().min(0).max(CLIP_MAX_S + 1).nullable().default(null),
});
const Flag = z.object({ targetType: z.enum(['post', 'comment', 'listing']), targetId: z.string().max(40), reason: z.enum(['privacy', 'abuse', 'spam', 'other']), note: z.string().trim().max(300).optional() });

function checkRange(start: number, end: number) {
  const d = end - start;
  if (!(d >= CLIP_MIN_S)) throw new HttpError(400, 'clip_too_short');
  if (d > CLIP_MAX_S + 0.05) throw new HttpError(400, 'clip_too_long');
}
async function checkCourt(env: Env, courtId: string | null) {
  if (courtId && !(await env.DB.prepare(`SELECT 1 FROM courts WHERE id = ? AND status = 'active'`).bind(courtId).first())) throw new HttpError(400, 'unknown_court');
}

/** The findings the author chose, cut down to what a viewer of the clip may see, with times relative to the clip. */
async function snapshotFindings(env: Env, video: VideoRow, ids: string[], start: number, end: number) {
  if (!ids.length) return [];
  const rep = await env.DB.prepare('SELECT report_json FROM reports WHERE video_id = ? AND rev = ?').bind(video.id, video.analysis_rev).first<{ report_json: string }>();
  const all = rep ? ((JSON.parse(rep.report_json).findings ?? []) as Finding[]) : [];
  return ids.map((id) => {
    const f = all.find((x) => x.id === id);
    if (!f) throw new HttpError(400, 'unknown_finding');
    // a finding about a moment outside the clip would describe footage the post does not contain
    if (f.evidence.end <= start || f.evidence.start >= end) throw new HttpError(400, 'finding_outside_clip');
    return {
      type: f.type, title: f.title, interpretation: f.interpretation, action: f.action, confidence: f.confidence,
      start: Math.max(0, f.evidence.start - start), end: Math.min(end - start, f.evidence.end - start),
    };
  });
}

async function enqueueClip(env: Env, postId: string) {
  await env.JOBS.send({ type: 'clip', postId });
}

/** Ask the media service to cut the clip. 'retry' when the service is busy or unreachable. */
export async function dispatchClip(env: Env, postId: string): Promise<'ack' | 'retry'> {
  const post = await env.DB.prepare('SELECT * FROM posts WHERE id = ?').bind(postId).first<PostRow>();
  if (!post || post.status !== 'processing') return 'ack';
  if (post.dispatched_at && now() - post.dispatched_at < 60_000) return 'ack'; // a run is in flight
  if (post.attempts >= MAX_ATTEMPTS) {
    await env.DB.prepare(`UPDATE posts SET status = 'failed', status_detail = 'service_unavailable', updated_at = ? WHERE id = ? AND status = 'processing'`).bind(now(), postId).run();
    return 'ack';
  }
  const base = env.PUBLIC_BASE_URL.replace(/\/$/, '');
  let sourcePath: string;
  if (post.origin === 'upload') sourcePath = await signPath(env.URL_SIGNING_SECRET, 'GET', `/internal/posts/${post.id}/source`, 3600);
  else {
    const v = post.video_id ? await env.DB.prepare(`SELECT id, media_id, playback_key FROM videos WHERE id = ? AND user_id = ? AND status != 'deleting'`).bind(post.video_id, post.user_id).first<{ id: string; media_id: string | null; playback_key: string | null }>() : null;
    if (!v || v.media_id || !v.playback_key) {
      await env.DB.prepare(`UPDATE posts SET status = 'failed', status_detail = 'source_gone', updated_at = ? WHERE id = ?`).bind(now(), postId).run();
      return 'ack';
    }
    sourcePath = await signPath(env.URL_SIGNING_SECRET, 'GET', `/media/${v.id}/playback.mp4`, 3600);
  }
  const token = randomToken(12);
  const body = JSON.stringify({
    clip_id: post.id, token, start: post.start_s, end: post.end_s, max_seconds: CLIP_MAX_S,
    source_url: base + sourcePath,
    upload_url: base + (await signPath(env.URL_SIGNING_SECRET, 'PUT', `/internal/posts/${post.id}/${token}/`, 3600)),
    callback_url: `${base}/internal/posts/${post.id}/done`,
  });
  await env.DB.prepare('UPDATE posts SET job_token = ?, attempts = attempts + 1, dispatched_at = ?, updated_at = ? WHERE id = ?').bind(token, now(), now(), postId).run();
  try {
    const r = await fetch(`${mediaServiceUrl(env)}/v1/clips`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-mpc-signature': await signBody(env.SERVICE_SECRET, body) } });
    if (r.status === 202) return 'ack';
    logSafe('clip.dispatch_refused', { postId, status: r.status });
  } catch {
    logSafe('clip.dispatch_unreachable', { postId });
  }
  await env.DB.prepare('UPDATE posts SET dispatched_at = NULL WHERE id = ? AND job_token = ?').bind(postId, token).run();
  return 'retry';
}

/** Cron: re-dispatch clips that never started or went quiet, and drop abandoned uploads. */
export async function sweepPosts(env: Env) {
  const t = now();
  const stuck = (await env.DB.prepare(`SELECT id FROM posts WHERE status = 'processing' AND (dispatched_at IS NULL OR dispatched_at < ?) AND updated_at < ? LIMIT 10`).bind(t - 10 * 60_000, t - 2 * 60_000).all<{ id: string }>()).results ?? [];
  for (const p of stuck) {
    await env.DB.prepare('UPDATE posts SET dispatched_at = NULL WHERE id = ?').bind(p.id).run();
    await enqueueClip(env, p.id);
  }
  const dead = (await env.DB.prepare(`SELECT * FROM posts WHERE status = 'uploading' AND updated_at < ? LIMIT 5`).bind(t - 24 * 3600_000).all<PostRow>()).results ?? [];
  for (const p of dead) await deletePost(env, p);
}

export async function deletePost(env: Env, post: PostRow) {
  if (post.upload_id) {
    try { await env.MEDIA.resumeMultipartUpload(pkeys.source(post.id), post.upload_id).abort(); } catch { /* already gone */ }
  }
  // make it unreachable first, then remove the objects
  await env.DB.prepare(`UPDATE posts SET status = 'unpublished', updated_at = ? WHERE id = ?`).bind(now(), post.id).run();
  await purgePrefix(env, pkeys.prefix(post.id));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM post_likes WHERE post_id = ?').bind(post.id),
    env.DB.prepare('DELETE FROM comments WHERE post_id = ?').bind(post.id),
    env.DB.prepare('DELETE FROM post_parts WHERE post_id = ?').bind(post.id),
    env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(post.id),
  ]);
}

/** Posts cut from an analysis go when the analysis is deleted only if they were never published: a published clip is the author's own separate copy. */
export async function onVideoDeleted(env: Env, videoId: string) {
  const rows = (await env.DB.prepare(`SELECT * FROM posts WHERE video_id = ? AND status IN ('processing', 'failed')`).bind(videoId).all<PostRow>()).results ?? [];
  for (const p of rows) await deletePost(env, p);
  await env.DB.prepare('UPDATE posts SET video_id = NULL WHERE video_id = ?').bind(videoId).run();
}

const SELECT = `SELECT p.*, u.username AS a_username, IFNULL(u.display_name, u.username) AS a_name, u.avatar_rev AS a_avatar, c.name AS court_name, c.city AS court_city,
  (SELECT COUNT(*) FROM post_likes l WHERE l.post_id = p.id) AS likes,
  (SELECT COUNT(*) FROM comments k WHERE k.post_id = p.id AND k.deleted_at IS NULL) AS comments_n,
  EXISTS (SELECT 1 FROM post_likes l WHERE l.post_id = p.id AND l.user_id = ?1) AS liked
  FROM posts p JOIN users u ON u.id = p.user_id LEFT JOIN courts c ON c.id = p.court_id`;

async function view(env: Env, r: any, viewer: string) {
  const mine = r.user_id === viewer;
  const ready = !!r.duration;
  // the author previews through an author-only path; everyone else gets the path that requires "published"
  const scope = mine && r.status !== 'published' ? 'a/' : '';
  // every other link names the viewer it was issued to: the media route asks again, on each request, whether that viewer may still see the post
  const url = (name: string) => signPath(env.URL_SIGNING_SECRET, 'GET', `/pm/${r.id}/${scope || `${viewer}/`}${name}`, 3600);
  return {
    id: r.id, mine, status: mine ? r.status : 'published', statusDetail: mine ? r.status_detail : null, origin: mine ? r.origin : undefined,
    author: { username: r.a_username, name: r.a_name, avatarUrl: avatarUrl(r.a_username, r.a_avatar) },
    caption: r.caption, court: r.court_id ? { id: r.court_id, name: r.court_name, city: r.court_city } : null,
    duration: r.duration, width: r.width, height: r.height,
    findings: JSON.parse(r.findings_json), likes: r.likes, liked: !!r.liked, comments: r.comments_n,
    createdAt: r.created_at, publishedAt: r.published_at,
    clipUrl: ready ? await url('clip.mp4') : null, posterUrl: ready ? await url('poster.jpg') : null,
  };
}

/** A post the viewer may see: their own, or a published one whose author they may see (not blocked; an approved follower if the profile is private). Anything else does not exist for them. */
async function visiblePost(env: Env, id: string, viewer: string) {
  const r = await env.DB.prepare(`${SELECT} WHERE p.id = ?2 AND ${canSeeSql('?1')}`).bind(viewer, id).first<any>();
  if (!r || (r.status !== 'published' && r.user_id !== viewer)) throw new HttpError(404, 'not_found');
  return r;
}

export async function routeFeed(req: Request, env: Env, p: string, m: string, s: Session, url: URL): Promise<Response | null> {
  if (!/^\/api\/(feed|posts|comments|flags)(\/|$)/.test(p)) return null;
  if (!s.account) throw new HttpError(403, 'account_required'); // the community is for members
  const uid = s.userId;

  if (p === '/api/feed' && m === 'GET') {
    const cur = /^(\d+)_(p_[a-z0-9]+)$/.exec(url.searchParams.get('cursor') ?? '');
    const author = url.searchParams.get('user');
    const rows = (await env.DB.prepare(`${SELECT} WHERE p.status = 'published'
        AND (?2 IS NULL OR p.published_at < ?2 OR (p.published_at = ?2 AND p.id < ?3))
        AND (?4 IS NULL OR u.username_lc = ?4)
        AND ${canSeeSql('?1')}
        AND NOT EXISTS (SELECT 1 FROM flags f WHERE f.reporter_id = ?1 AND f.target_type = 'post' AND f.target_id = p.id)
        ORDER BY p.published_at DESC, p.id DESC LIMIT ${PAGE + 1}`)
      .bind(uid, cur ? Number(cur[1]) : null, cur ? cur[2] : null, author ? author.toLowerCase() : null).all<any>()).results ?? [];
    const page = rows.slice(0, PAGE);
    const last = page[page.length - 1];
    return json({ posts: await Promise.all(page.map((r) => view(env, r, uid))), next: rows.length > PAGE ? `${last.published_at}_${last.id}` : null });
  }
  if (p === '/api/posts/mine' && m === 'GET') {
    const rows = (await env.DB.prepare(`${SELECT} WHERE p.user_id = ?1 AND p.status != 'uploading' ORDER BY p.created_at DESC LIMIT 50`).bind(uid).all<any>()).results ?? [];
    return json({ posts: await Promise.all(rows.map((r) => view(env, r, uid))) });
  }

  if (p === '/api/posts' && m === 'POST') {
    const b = Create.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request', b.error.issues[0].path.join('.'));
    const d = b.data;
    checkRange(d.start, d.end);
    await checkCourt(env, d.courtId);
    const t = now();
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM posts WHERE user_id = ? AND created_at > ?').bind(uid, t - 24 * 3600_000).first<{ n: number }>();
    if ((recent?.n ?? 0) >= 20) throw new HttpError(429, 'too_many_posts');
    const id = newId('p_');
    if (d.origin === 'upload') {
      if (d.size > MAX_FEED_UPLOAD) throw new HttpError(413, 'file_too_large');
      const ext = d.filename.toLowerCase().split('.').pop() ?? '';
      if (!TYPES.includes(d.contentType.toLowerCase()) && !['mp4', 'mov', 'm4v'].includes(ext)) throw new HttpError(415, 'unsupported_type');
      const mpu = await env.MEDIA.createMultipartUpload(pkeys.source(id), { httpMetadata: { contentType: d.contentType || 'video/mp4' } });
      await env.DB.prepare(`INSERT INTO posts (id, user_id, origin, start_s, end_s, caption, court_id, status, upload_id, part_size, size_bytes, content_type, created_at, updated_at)
          VALUES (?, ?, 'upload', ?, ?, ?, ?, 'uploading', ?, ?, ?, ?, ?, ?)`).bind(id, uid, d.start, d.end, d.caption, d.courtId, mpu.uploadId, PART_SIZE, d.size, d.contentType, t, t).run();
      return json({ id, partSize: PART_SIZE, parts: Math.ceil(d.size / PART_SIZE) }, 201);
    }
    // from an analysis: only the person who uploaded the footage can publish from it
    const v = await env.DB.prepare(`SELECT * FROM videos WHERE id = ? AND user_id = ? AND status != 'deleting'`).bind(d.videoId, uid).first<VideoRow>();
    if (!v) throw new HttpError(404, 'not_found');
    if (v.media_id) throw new HttpError(403, 'not_owner');
    if (!v.playback_key || !v.duration) throw new HttpError(409, 'not_ready');
    if (d.end > v.duration + 0.5) throw new HttpError(400, 'range_outside_video');
    const findings = await snapshotFindings(env, v, d.findingIds, d.start, d.end);
    await env.DB.prepare(`INSERT INTO posts (id, user_id, origin, video_id, start_s, end_s, caption, court_id, findings_json, status, created_at, updated_at)
        VALUES (?, ?, 'analysis', ?, ?, ?, ?, ?, ?, 'processing', ?, ?)`).bind(id, uid, v.id, d.start, d.end, d.caption, d.courtId, JSON.stringify(findings), t, t).run();
    await enqueueClip(env, id);
    return json({ id }, 201);
  }

  if (p === '/api/flags' && m === 'POST') {
    const b = Flag.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    if (b.data.targetType === 'post') await visiblePost(env, b.data.targetId, uid);
    else if (b.data.targetType === 'listing') {
      // only a listing the reporter can open, and not their own
      const l = await listingVisible(env, b.data.targetId, uid);
      if (!l || l.sellerId === uid) throw new HttpError(404, 'not_found');
    } else {
      const c = await env.DB.prepare('SELECT post_id FROM comments WHERE id = ? AND deleted_at IS NULL').bind(b.data.targetId).first<{ post_id: string }>();
      if (!c) throw new HttpError(404, 'not_found');
      await visiblePost(env, c.post_id, uid);
    }
    await env.DB.prepare(`INSERT INTO flags (id, reporter_id, target_type, target_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING`)
      .bind(newId('f_'), uid, b.data.targetType, b.data.targetId, b.data.reason, b.data.note ?? null, now()).run();
    logSafe('flag.created', { type: b.data.targetType, reason: b.data.reason });
    return json({ ok: true }, 201);
  }

  const cm = /^\/api\/comments\/(k_[a-z0-9]+)$/.exec(p);
  if (cm && m === 'DELETE') {
    const c = await env.DB.prepare('SELECT c.user_id, p.user_id AS post_owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ? AND c.deleted_at IS NULL').bind(cm[1]).first<{ user_id: string; post_owner: string }>();
    if (!c) throw new HttpError(404, 'not_found');
    if (c.user_id !== uid && c.post_owner !== uid) throw new HttpError(403, 'forbidden');
    await env.DB.prepare(`UPDATE comments SET deleted_at = ?, body = '' WHERE id = ?`).bind(now(), cm[1]).run();
    return json({ ok: true });
  }

  const pm = /^\/api\/posts\/(p_[a-z0-9]+)(\/.*)?$/.exec(p);
  if (!pm) return null;
  const id = pm[1];
  const sub = pm[2] ?? '';

  // ---- anyone who may see the post --------------------------------------------------------------
  if (sub === '' && m === 'GET') return json({ post: await view(env, await visiblePost(env, id, uid), uid) });
  if (sub === '/like' && (m === 'PUT' || m === 'DELETE')) {
    const r = await visiblePost(env, id, uid);
    if (r.status !== 'published') throw new HttpError(409, 'not_published');
    if (m === 'PUT') await env.DB.prepare('INSERT INTO post_likes (post_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(id, uid, now()).run();
    else await env.DB.prepare('DELETE FROM post_likes WHERE post_id = ? AND user_id = ?').bind(id, uid).run();
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM post_likes WHERE post_id = ?').bind(id).first<{ n: number }>();
    return json({ liked: m === 'PUT', likes: n?.n ?? 0 });
  }
  if (sub === '/comments' && m === 'GET') {
    await visiblePost(env, id, uid);
    const after = Number(url.searchParams.get('after') ?? 0);
    const rows = (await env.DB.prepare(`SELECT k.id, k.parent_id, k.kind, k.at_s, k.body, k.created_at, k.deleted_at, k.user_id, u.username, IFNULL(u.display_name, u.username) AS name, u.avatar_rev
        FROM comments k JOIN users u ON u.id = k.user_id WHERE k.post_id = ? AND k.created_at > ? ORDER BY k.created_at, k.id LIMIT 51`).bind(id, after).all<any>()).results ?? [];
    const page = rows.slice(0, 50);
    return json({
      comments: page.map((k) => ({ id: k.id, parentId: k.parent_id, kind: k.kind, atS: k.at_s, body: k.deleted_at ? '' : k.body, deleted: !!k.deleted_at, createdAt: k.created_at, mine: k.user_id === uid, author: { username: k.username, name: k.name, avatarUrl: avatarUrl(k.username, k.avatar_rev) } })),
      next: rows.length > 50 ? page[page.length - 1].created_at : null,
    });
  }
  if (sub === '/comments' && m === 'POST') {
    const r = await visiblePost(env, id, uid);
    if (r.status !== 'published') throw new HttpError(409, 'not_published');
    const b = NewComment.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_comment');
    const d = b.data;
    if (d.kind === 'feedback' && (d.atS === null || d.atS > (r.duration ?? 0) + 0.5)) throw new HttpError(400, 'bad_timestamp');
    if (d.parentId) {
      const par = await env.DB.prepare('SELECT parent_id FROM comments WHERE id = ? AND post_id = ? AND deleted_at IS NULL').bind(d.parentId, id).first<{ parent_id: string | null }>();
      if (!par || par.parent_id) throw new HttpError(400, 'bad_parent'); // one level of replies
    }
    const t = now();
    const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM comments WHERE user_id = ? AND created_at > ?').bind(uid, t - 3600_000).first<{ n: number }>();
    if ((recent?.n ?? 0) >= 60) throw new HttpError(429, 'too_many_comments');
    const cid = newId('k_');
    await env.DB.prepare('INSERT INTO comments (id, post_id, user_id, parent_id, kind, at_s, body, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .bind(cid, id, uid, d.parentId, d.parentId ? 'comment' : d.kind, d.parentId || d.kind !== 'feedback' ? null : d.atS, d.body, t).run();
    return json({ id: cid, createdAt: t }, 201);
  }

  // ---- the author only ----------------------------------------------------------------------------
  const post = await env.DB.prepare('SELECT * FROM posts WHERE id = ? AND user_id = ?').bind(id, uid).first<PostRow>();
  if (!post) throw new HttpError(404, 'not_found');

  const part = /^\/parts\/(\d+)$/.exec(sub);
  if (part && m === 'PUT') {
    if (post.status !== 'uploading' || !post.upload_id) throw new HttpError(409, 'not_uploading');
    const n = Number(part[1]);
    const total = Math.ceil(post.size_bytes! / post.part_size!);
    if (n < 1 || n > total) throw new HttpError(400, 'bad_part_number');
    const expected = n < total ? post.part_size! : post.size_bytes! - post.part_size! * (total - 1);
    const len = Number(req.headers.get('content-length') ?? -1);
    if (len !== expected || !req.body) throw new HttpError(400, 'bad_part_size');
    const up = await env.MEDIA.resumeMultipartUpload(pkeys.source(id), post.upload_id).uploadPart(n, req.body);
    await env.DB.prepare(`INSERT INTO post_parts (post_id, part_number, etag, size_bytes) VALUES (?, ?, ?, ?) ON CONFLICT (post_id, part_number) DO UPDATE SET etag = excluded.etag, size_bytes = excluded.size_bytes`).bind(id, n, up.etag, len).run();
    return json({ part: n, ok: true });
  }
  if (sub === '/upload' && m === 'GET') {
    const parts = (await env.DB.prepare('SELECT part_number FROM post_parts WHERE post_id = ? ORDER BY part_number').bind(id).all<{ part_number: number }>()).results ?? [];
    return json({ status: post.status, uploadedParts: parts.map((x) => x.part_number) });
  }
  if (sub === '/complete' && m === 'POST') {
    if (post.status !== 'uploading') return json({ status: post.status });
    const total = Math.ceil(post.size_bytes! / post.part_size!);
    const parts = (await env.DB.prepare('SELECT part_number, etag FROM post_parts WHERE post_id = ? ORDER BY part_number').bind(id).all<{ part_number: number; etag: string }>()).results ?? [];
    if (parts.length !== total) throw new HttpError(409, 'parts_missing');
    await env.MEDIA.resumeMultipartUpload(pkeys.source(id), post.upload_id!).complete(parts.map((x) => ({ partNumber: x.part_number, etag: x.etag })));
    await env.DB.batch([
      env.DB.prepare(`UPDATE posts SET status = 'processing', upload_id = NULL, updated_at = ? WHERE id = ?`).bind(now(), id),
      env.DB.prepare('DELETE FROM post_parts WHERE post_id = ?').bind(id),
    ]);
    await enqueueClip(env, id);
    return json({ status: 'processing' });
  }
  if (sub === '' && m === 'PATCH') {
    const b = Patch.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    if (b.data.courtId !== undefined) await checkCourt(env, b.data.courtId);
    await env.DB.prepare('UPDATE posts SET caption = ?, court_id = ?, updated_at = ? WHERE id = ?')
      .bind(b.data.caption ?? post.caption, b.data.courtId === undefined ? post.court_id : b.data.courtId, now(), id).run();
    return json({ post: await view(env, await visiblePost(env, id, uid), uid) });
  }
  if (sub === '/publish' && m === 'POST') {
    const b = (await readJson(req)) as { confirmRights?: unknown };
    if (b.confirmRights !== true) throw new HttpError(400, 'rights_not_confirmed');
    if (post.status === 'published') return json({ status: 'published' });
    if ((post.status !== 'draft' && post.status !== 'unpublished') || !post.duration) throw new HttpError(409, 'not_ready');
    const t = now();
    await env.DB.prepare(`UPDATE posts SET status = 'published', rights_confirmed_at = ?, published_at = ?, updated_at = ? WHERE id = ?`).bind(t, t, t, id).run();
    // the trimmed clip is all a post keeps: the full direct upload is not needed any more
    if (post.origin === 'upload') await env.MEDIA.delete(pkeys.source(id));
    logSafe('post.published', { postId: id });
    return json({ status: 'published' });
  }
  if (sub === '/unpublish' && m === 'POST') {
    if (post.status === 'published') await env.DB.prepare(`UPDATE posts SET status = 'unpublished', updated_at = ? WHERE id = ?`).bind(now(), id).run();
    return json({ status: post.status === 'published' ? 'unpublished' : post.status });
  }
  if (sub === '/retry' && m === 'POST') {
    if (post.status !== 'failed') throw new HttpError(409, 'not_failed');
    await env.DB.prepare(`UPDATE posts SET status = 'processing', status_detail = NULL, attempts = 0, dispatched_at = NULL, updated_at = ? WHERE id = ?`).bind(now(), id).run();
    await enqueueClip(env, id);
    return json({ status: 'processing' });
  }
  if (sub === '' && m === 'DELETE') {
    await deletePost(env, post);
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}

/** /pm/<post>/<viewer>/clip.mp4 (published, and visible to that viewer, right now) and /pm/<post>/a/clip.mp4 (issued to the author only). */
export async function routePostMedia(req: Request, env: Env, url: URL): Promise<Response> {
  const mm = /^\/pm\/(p_[a-z0-9]+)\/(a|u_[a-z0-9]+)\/(clip\.mp4|poster\.jpg)$/.exec(url.pathname);
  if (!mm || req.method !== 'GET' || !(await verifyPath(env.URL_SIGNING_SECRET, 'GET', url))) throw new HttpError(403, 'invalid_signature');
  if (mm[2] === 'a') {
    if (!(await env.DB.prepare('SELECT 1 FROM posts WHERE id = ?').bind(mm[1]).first())) throw new HttpError(404, 'not_found');
  } else {
    // The signature only proves that this viewer was once given the link. Whether they may still watch is
    // decided now, for every request and every byte range: the post is published, the viewer still has a
    // live session, nobody blocked anybody, and a private author still has them as an approved follower.
    const ok = await env.DB.prepare(`SELECT 1 FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?2 AND p.status = 'published' AND ${canSeeSql('?1')}
        AND EXISTS (SELECT 1 FROM sessions s WHERE s.user_id = ?1 AND s.expires_at > ?3)`).bind(mm[2], mm[1], now()).first();
    if (!ok) throw new HttpError(404, 'not_found');
  }
  return serveObject(req, env, pkeys.file(mm[1], mm[3]), 'private, no-store');
}

/** Media-service side of trimming: source download, clip upload, completion callback. */
export async function routePostInternal(req: Request, env: Env, url: URL): Promise<Response | null> {
  const p = url.pathname;
  let mm = /^\/internal\/posts\/(p_[a-z0-9]+)\/source$/.exec(p);
  if (mm && req.method === 'GET') {
    if (!(await verifyPath(env.URL_SIGNING_SECRET, 'GET', url))) throw new HttpError(403, 'invalid_signature');
    return serveObject(req, env, pkeys.source(mm[1]), 'no-store');
  }
  mm = /^\/internal\/posts\/(p_[a-z0-9]+)\/([\w-]+)\/(clip\.mp4|poster\.jpg)$/.exec(p);
  if (mm && req.method === 'PUT') {
    const prefix = new URL(url.toString());
    prefix.pathname = `/internal/posts/${mm[1]}/${mm[2]}/`;
    if (!(await verifyPath(env.URL_SIGNING_SECRET, 'PUT', prefix))) throw new HttpError(403, 'invalid_signature');
    const post = await env.DB.prepare('SELECT status, job_token FROM posts WHERE id = ?').bind(mm[1]).first<{ status: string; job_token: string | null }>();
    if (!post || post.status !== 'processing' || post.job_token !== mm[2]) throw new HttpError(409, 'job_inactive');
    await env.MEDIA.put(pkeys.file(mm[1], mm[3]), req.body, { httpMetadata: { contentType: mm[3].endsWith('.mp4') ? 'video/mp4' : 'image/jpeg' } });
    return json({ ok: true });
  }
  mm = /^\/internal\/posts\/(p_[a-z0-9]+)\/done$/.exec(p);
  if (mm && req.method === 'POST') {
    const raw = await req.text();
    if (!(await verifyBody(env.SERVICE_SECRET, req.headers.get('x-mpc-signature'), raw))) throw new HttpError(401, 'bad_signature');
    const b = JSON.parse(raw) as { token: string; ok: boolean; duration?: number; width?: number; height?: number; error?: string; retryable?: boolean };
    const t = now();
    const cur = await env.DB.prepare('SELECT status, job_token FROM posts WHERE id = ?').bind(mm[1]).first<{ status: string; job_token: string | null }>();
    if (!cur || cur.status !== 'processing' || cur.job_token !== b.token) return json({ ok: true, ignored: true }); // another run, or the post is gone
    if (b.ok) {
      const d = Number(b.duration);
      // the served object must really be the trimmed clip
      if (!(d > 0 && d <= CLIP_MAX_S + 1) || !(await env.MEDIA.head(pkeys.file(mm[1], 'clip.mp4')))) throw new HttpError(400, 'bad_clip');
      await env.DB.prepare(`UPDATE posts SET status = 'draft', status_detail = NULL, duration = ?, width = ?, height = ?, updated_at = ? WHERE id = ? AND status = 'processing' AND job_token = ?`)
        .bind(d, b.width ?? null, b.height ?? null, t, mm[1], b.token).run();
    } else if (b.retryable) {
      await env.DB.prepare(`UPDATE posts SET dispatched_at = NULL, updated_at = ? WHERE id = ? AND status = 'processing' AND job_token = ?`).bind(t - 3 * 60_000, mm[1], b.token).run();
    } else {
      await env.DB.prepare(`UPDATE posts SET status = 'failed', status_detail = ?, updated_at = ? WHERE id = ? AND status = 'processing' AND job_token = ?`)
        .bind(String(b.error ?? 'failed').slice(0, 200), t, mm[1], b.token).run();
    }
    return json({ ok: true });
  }
  return null;
}
