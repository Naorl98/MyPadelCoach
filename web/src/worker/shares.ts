// Private doubles sharing: the owner of an analysed video invites one partner per link. Accepting gives
// the partner their own video row (player selection, points, report) that reads the original's processed
// media, so nothing is processed twice and neither player can change the other's report.
import type { Session } from './auth';
import type { Env } from './env';
import { deleteVideo } from './api';
import { enqueueAnalysis, VideoRow } from './jobs';
import { HttpError, json, logSafe, newId, now, randomToken, sha256 } from './lib';

const TTL_MS = 14 * 24 * 3600 * 1000;
const MAX_ACTIVE = 5;

interface ShareRow { id: string; video_id: string; owner_id: string; created_at: number; expires_at: number; revoked_at: number | null; accepted_by: string | null; accepted_video_id: string | null; accepted_at: number | null }

/** /api/videos/:id/shares... (the caller already proved the video is theirs) */
export async function videoShares(req: Request, env: Env, video: VideoRow, sub: string, m: string, s: Session): Promise<Response> {
  if (video.media_id) throw new HttpError(403, 'not_owner'); // a shared copy cannot be shared onward
  if (sub === '/shares' && m === 'GET') {
    const rows = (await env.DB.prepare(`SELECT vs.id, vs.created_at, vs.expires_at, vs.accepted_at, IFNULL(u.display_name, u.username) AS partner
        FROM video_shares vs LEFT JOIN users u ON u.id = vs.accepted_by WHERE vs.video_id = ? AND vs.revoked_at IS NULL AND (vs.accepted_by IS NOT NULL OR vs.expires_at > ?) ORDER BY vs.created_at DESC`)
      .bind(video.id, now()).all()).results ?? [];
    return json({ shares: rows });
  }
  if (sub === '/shares' && m === 'POST') {
    if (!video.input_key) throw new HttpError(409, 'not_ready');
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM video_shares WHERE video_id = ? AND revoked_at IS NULL AND (accepted_by IS NOT NULL OR expires_at > ?)').bind(video.id, now()).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_ACTIVE) throw new HttpError(409, 'too_many_shares');
    const token = randomToken(24);
    const id = newId('s_');
    const t = now();
    await env.DB.prepare('INSERT INTO video_shares (id, video_id, owner_id, token_hash, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, video.id, s.userId, await sha256(token), t, t + TTL_MS).run();
    // the token is returned once and only its hash is stored
    return json({ id, token, url: `${env.PUBLIC_BASE_URL}/#/join/${token}`, expiresAt: t + TTL_MS }, 201);
  }
  const dm = /^\/shares\/(s_[a-z0-9]+)$/.exec(sub);
  if (dm && m === 'DELETE') {
    const sh = await env.DB.prepare('SELECT * FROM video_shares WHERE id = ? AND video_id = ?').bind(dm[1], video.id).first<ShareRow>();
    if (!sh) throw new HttpError(404, 'not_found');
    await env.DB.prepare('UPDATE video_shares SET revoked_at = ? WHERE id = ?').bind(now(), sh.id).run();
    if (sh.accepted_video_id) {
      const copy = await env.DB.prepare('SELECT * FROM videos WHERE id = ? AND media_id = ?').bind(sh.accepted_video_id, video.id).first<VideoRow>();
      if (copy) await deleteVideo(env, copy); // the partner's copy and report go; the original is untouched
    }
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}

/** /api/shares/:token — what an invited partner sees and does. */
export async function routeShares(req: Request, env: Env, p: string, m: string, s: Session): Promise<Response | null> {
  const mm = /^\/api\/shares\/([\w-]{20,64})(\/accept)?$/.exec(p);
  if (!mm) return null;
  const sh = await env.DB.prepare('SELECT * FROM video_shares WHERE token_hash = ?').bind(await sha256(mm[1])).first<ShareRow>();
  const video = sh && !sh.revoked_at ? await env.DB.prepare(`SELECT * FROM videos WHERE id = ? AND status != 'deleting'`).bind(sh.video_id).first<VideoRow>() : null;
  if (!sh || !video) throw new HttpError(404, 'invite_not_found');
  const mine = sh.accepted_by === s.userId;
  if (sh.accepted_by && !mine) throw new HttpError(410, 'invite_used');
  if (!sh.accepted_by && sh.expires_at < now()) throw new HttpError(410, 'invite_expired');
  const owner = await env.DB.prepare('SELECT IFNULL(display_name, username) AS name FROM users WHERE id = ?').bind(sh.owner_id).first<{ name: string | null }>();

  if (!mm[2] && m === 'GET') {
    return json({ ownerName: owner?.name ?? null, duration: video.duration, createdAt: video.created_at, own: sh.owner_id === s.userId, acceptedVideoId: mine ? sh.accepted_video_id : null });
  }
  if (mm[2] && m === 'POST') {
    if (mine && sh.accepted_video_id) return json({ videoId: sh.accepted_video_id });
    if (sh.owner_id === s.userId) throw new HttpError(409, 'own_invite');
    if (!video.input_key) throw new HttpError(409, 'not_ready');
    const id = newId('v_');
    const t = now();
    // claim the invite first, atomically: two people opening the same link cannot both get in
    const claim = await env.DB.prepare('UPDATE video_shares SET accepted_by = ?, accepted_video_id = ?, accepted_at = ? WHERE id = ? AND accepted_by IS NULL AND revoked_at IS NULL').bind(s.userId, id, t, sh.id).run();
    if (!claim.meta.changes) throw new HttpError(410, 'invite_used');
    const pts = (await env.DB.prepare('SELECT idx, start_s, end_s, source, confidence, play_json FROM points WHERE video_id = ? ORDER BY idx').bind(video.id).all<any>()).results ?? [];
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO videos (id, user_id, title, filename, size_bytes, content_type, kind, mode, focus, level, status, source_key, part_size, playback_key, input_key, duration, width, height,
          probe_json, quality_json, identity_json, calibration_json, analysis_rev, media_id, shared_by, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'analyzing', ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, ?, ?, ?)`)
        .bind(id, s.userId, video.title, video.filename, video.size_bytes, video.content_type, video.kind, video.mode, video.focus, video.level, video.source_key, video.part_size,
          video.playback_key, video.input_key, video.duration, video.width, video.height, video.probe_json, video.quality_json, video.calibration_json ?? null, video.id, sh.owner_id, t, t),
      // the play boundaries the owner already confirmed carry over; the partner's player selection does not
      ...pts.map((q) => env.DB.prepare(`INSERT INTO points (id, video_id, idx, start_s, end_s, source, confidence, play_json, status, rev, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'pending', -1, ?)`)
        .bind(newId('p_'), id, q.idx, q.start_s, q.end_s, q.source, q.confidence, q.play_json, t)),
    ]);
    await enqueueAnalysis(env, id, null);
    logSafe('share.accepted', { videoId: video.id, copyId: id });
    return json({ videoId: id }, 201);
  }
  return null;
}
