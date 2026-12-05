// Followers, private profiles, avatars, connected devices and account deletion.
//
// One rule decides who may see a member's posts, and every place that returns a post, a poster or
// clip bytes asks it again at request time (see canSeeSql): the member themself, or anybody who is
// not blocked in either direction and, for a private profile, follows with an approved request.
// Following never opens private analyses or doubles shares: those have their own permissions (shares.ts).
import { z } from 'zod';
import { cookieFor, verifyPassword, type Session } from './auth';
import { deleteVideo, serveObject } from './api';
import type { VideoRow } from './jobs';
import type { Env } from './env';
import { deletePost } from './feed';
import { deleteListingsOf } from './market';
import { deleteReelOf } from './reels';
import { HttpError, json, logSafe, now, readJson } from './lib';

/**
 * SQL condition: the viewer bound at `v` may see what `author` (a user id column) publishes.
 * `priv` is that author's is_private column.
 */
export const canSeeSql = (v: string, author = 'p.user_id', priv = 'u.is_private') =>
  `(${author} = ${v} OR (NOT EXISTS (SELECT 1 FROM blocks bl WHERE (bl.blocker_id = ${v} AND bl.blocked_id = ${author}) OR (bl.blocker_id = ${author} AND bl.blocked_id = ${v}))
    AND (${priv} = 0 OR EXISTS (SELECT 1 FROM follows fw WHERE fw.follower_id = ${v} AND fw.followee_id = ${author} AND fw.state = 'active'))))`;

export const canSeeUser = async (env: Env, viewer: string, author: string) =>
  !!(await env.DB.prepare(`SELECT 1 FROM users u WHERE u.id = ?2 AND u.deleted_at IS NULL AND ${canSeeSql('?1', 'u.id')}`).bind(viewer, author).first());

export const avatarUrl = (username: string | null, rev: number | null) => (username && rev ? `/api/avatars/${encodeURIComponent(username)}?r=${rev}` : null);
const avatarKey = (userId: string) => `avatars/${userId}`;
const AVATAR_MAX = 600 * 1024;

interface Target { id: string; username: string; name: string; is_private: number; avatar_rev: number | null }
const target = (env: Env, username: string) =>
  env.DB.prepare('SELECT id, username, IFNULL(display_name, username) AS name, is_private, avatar_rev FROM users WHERE username_lc = ? AND deleted_at IS NULL')
    .bind(decodeURIComponent(username).trim().toLowerCase()).first<Target>();
const blockedEither = async (env: Env, a: string, b: string) =>
  !!(await env.DB.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1)').bind(a, b).first());
const followState = async (env: Env, follower: string, followee: string) =>
  ((await env.DB.prepare('SELECT state FROM follows WHERE follower_id = ? AND followee_id = ?').bind(follower, followee).first<{ state: 'pending' | 'active' }>())?.state ?? 'none') as 'none' | 'pending' | 'active';
const person = (r: { username: string; name: string; avatar_rev: number | null }) => ({ username: r.username, name: r.name, avatarUrl: avatarUrl(r.username, r.avatar_rev) });

export async function socialCounts(env: Env, userId: string) {
  const r = await env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM follows WHERE followee_id = ?1 AND state = 'active') AS followers,
      (SELECT COUNT(*) FROM follows WHERE follower_id = ?1 AND state = 'active') AS following,
      (SELECT COUNT(*) FROM follows WHERE followee_id = ?1 AND state = 'pending') AS requests,
      (SELECT COUNT(*) FROM posts WHERE user_id = ?1 AND status = 'published') AS posts`).bind(userId).first<{ followers: number; following: number; requests: number; posts: number }>();
  return r ?? { followers: 0, following: 0, requests: 0, posts: 0 };
}

/** What a viewer learns about their relationship with another member; null when a block hides the member altogether. */
export async function relationship(env: Env, viewer: string, t: { id: string; is_private: number }) {
  if (t.id === viewer) return { isMe: true, following: 'none' as const, followsMe: false, blockedByMe: false, canSeePosts: true };
  if (await env.DB.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').bind(t.id, viewer).first()) return null;
  const blockedByMe = !!(await env.DB.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').bind(viewer, t.id).first());
  const following = await followState(env, viewer, t.id);
  const followsMe = (await followState(env, t.id, viewer)) === 'active';
  return { isMe: false, following, followsMe, blockedByMe, canSeePosts: !blockedByMe && (!t.is_private || following === 'active') };
}

/** Called when one member blocks another: neither keeps following the other, and requests between them go. */
export const dropFollowsBetween = (env: Env, a: string, b: string) =>
  env.DB.prepare('DELETE FROM follows WHERE (follower_id = ?1 AND followee_id = ?2) OR (follower_id = ?2 AND followee_id = ?1)').bind(a, b);

const sniffImage = (b: Uint8Array) =>
  b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png'
  : b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 ? 'image/webp'
  : null;

export const deletionEnabled = (env: Env) => env.ACCOUNT_DELETION === 'on';

export async function routeSocial(req: Request, env: Env, p: string, m: string, s: Session): Promise<Response | null> {
  const uid = s.userId;
  const t = now();

  // ---- avatar -------------------------------------------------------------------------------------
  if (p === '/api/profile/avatar' && m === 'PUT') {
    const len = Number(req.headers.get('content-length') ?? -1);
    if (len <= 0 || len > AVATAR_MAX) throw new HttpError(413, 'avatar_too_large');
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length > AVATAR_MAX) throw new HttpError(413, 'avatar_too_large');
    const type = sniffImage(bytes); // the declared type is not trusted
    if (!type) throw new HttpError(415, 'unsupported_type');
    await env.MEDIA.put(avatarKey(uid), bytes, { httpMetadata: { contentType: type } });
    await env.DB.prepare('UPDATE users SET avatar_rev = ? WHERE id = ?').bind(t, uid).run();
    const u = await env.DB.prepare('SELECT username FROM users WHERE id = ?').bind(uid).first<{ username: string }>();
    return json({ avatarUrl: avatarUrl(u!.username, t) });
  }
  if (p === '/api/profile/avatar' && m === 'DELETE') {
    await env.DB.prepare('UPDATE users SET avatar_rev = NULL WHERE id = ?').bind(uid).run();
    await env.MEDIA.delete(avatarKey(uid));
    return json({ avatarUrl: null });
  }
  const am = /^\/api\/avatars\/([^/]{3,72})$/.exec(p);
  if (am && m === 'GET') {
    // members only (the gate in api.ts), and never across a block
    const u = await target(env, am[1]);
    if (!u || !u.avatar_rev || (u.id !== uid && (await blockedEither(env, uid, u.id)))) throw new HttpError(404, 'not_found');
    return serveObject(req, env, avatarKey(u.id), 'private, max-age=86400');
  }

  // ---- public or private profile --------------------------------------------------------------------
  if (p === '/api/privacy' && m === 'PUT') {
    const b = z.object({ isPrivate: z.boolean() }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET is_private = ? WHERE id = ?').bind(b.data.isPrivate ? 1 : 0, uid),
      // a profile that becomes public has nothing left to approve
      ...(b.data.isPrivate ? [] : [env.DB.prepare(`UPDATE follows SET state = 'active', updated_at = ? WHERE followee_id = ? AND state = 'pending'`).bind(t, uid)]),
    ]);
    return json({ isPrivate: b.data.isPrivate });
  }

  // ---- following ------------------------------------------------------------------------------------
  const fm = /^\/api\/users\/([^/]{3,72})\/(follow|followers|following)$/.exec(p);
  if (fm) {
    const u = await target(env, fm[1]);
    if (!u || (u.id !== uid && (await blockedEither(env, uid, u.id)) && fm[2] !== 'follow')) throw new HttpError(404, 'not_found');
    if (fm[2] === 'follow' && m === 'PUT') {
      if (u.id === uid) throw new HttpError(400, 'cannot_follow_self');
      if (await blockedEither(env, uid, u.id)) throw new HttpError(404, 'not_found');
      const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ? AND created_at > ?').bind(uid, t - 24 * 3600_000).first<{ n: number }>();
      if ((recent?.n ?? 0) >= 200) throw new HttpError(429, 'too_many_follows');
      // an existing row keeps its state: asking again never turns a pending request into an approved one
      await env.DB.prepare('INSERT INTO follows (follower_id, followee_id, state, created_at, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING')
        .bind(uid, u.id, u.is_private ? 'pending' : 'active', t, t).run();
      return json({ following: await followState(env, uid, u.id) });
    }
    if (fm[2] === 'follow' && m === 'DELETE') {
      // unfollow, or withdraw a request that is still waiting
      await env.DB.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').bind(uid, u.id).run();
      return json({ following: 'none' });
    }
    if (fm[2] !== 'follow' && m === 'GET') {
      if (!(await canSeeUser(env, uid, u.id))) throw new HttpError(403, 'private_profile');
      const mine = fm[2] === 'followers' ? 'f.followee_id' : 'f.follower_id', other = fm[2] === 'followers' ? 'f.follower_id' : 'f.followee_id';
      // people the viewer has blocked, or who blocked the viewer, are left out of the list
      const rows = (await env.DB.prepare(`SELECT o.username, IFNULL(o.display_name, o.username) AS name, o.avatar_rev, o.id = ?2 AS me,
          IFNULL((SELECT state FROM follows x WHERE x.follower_id = ?2 AND x.followee_id = o.id), 'none') AS following
          FROM follows f JOIN users o ON o.id = ${other} WHERE ${mine} = ?1 AND f.state = 'active' AND o.deleted_at IS NULL
          AND NOT EXISTS (SELECT 1 FROM blocks bl WHERE (bl.blocker_id = ?2 AND bl.blocked_id = o.id) OR (bl.blocker_id = o.id AND bl.blocked_id = ?2))
          ORDER BY f.updated_at DESC LIMIT 200`).bind(u.id, uid).all<any>()).results ?? [];
      return json({ users: rows.map((r) => ({ ...person(r), isMe: !!r.me, following: r.following })) });
    }
  }
  if (p === '/api/follows/requests' && m === 'GET') {
    const rows = (await env.DB.prepare(`SELECT o.username, IFNULL(o.display_name, o.username) AS name, o.avatar_rev, f.created_at FROM follows f JOIN users o ON o.id = f.follower_id
        WHERE f.followee_id = ? AND f.state = 'pending' AND o.deleted_at IS NULL ORDER BY f.created_at DESC LIMIT 200`).bind(uid).all<any>()).results ?? [];
    return json({ requests: rows.map((r) => ({ ...person(r), at: r.created_at })) });
  }
  const rm = /^\/api\/follows\/requests\/([^/]{3,72})\/(accept|decline)$/.exec(p);
  if (rm && m === 'POST') {
    const u = await target(env, rm[1]);
    if (!u) throw new HttpError(404, 'not_found');
    const r = rm[2] === 'accept'
      ? await env.DB.prepare(`UPDATE follows SET state = 'active', updated_at = ? WHERE follower_id = ? AND followee_id = ? AND state = 'pending'`).bind(t, u.id, uid).run()
      : await env.DB.prepare(`DELETE FROM follows WHERE follower_id = ? AND followee_id = ? AND state = 'pending'`).bind(u.id, uid).run();
    if (!r.meta.changes) throw new HttpError(404, 'no_request');
    return json({ ok: true });
  }
  const km = /^\/api\/followers\/([^/]{3,72})$/.exec(p);
  if (km && m === 'DELETE') {
    // remove a follower (or decline their request): from now on they are a stranger to a private profile
    const u = await target(env, km[1]);
    if (u) await env.DB.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').bind(u.id, uid).run();
    return json({ ok: true });
  }

  // ---- connected devices ----------------------------------------------------------------------------
  if (p === '/api/sessions' && m === 'GET') {
    const rows = (await env.DB.prepare('SELECT rowid AS id, token_hash, label, created_at, last_seen_at FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY last_seen_at DESC').bind(uid, t)
      .all<{ id: number; token_hash: string; label: string | null; created_at: number; last_seen_at: number }>()).results ?? [];
    return json({ sessions: rows.map((r) => ({ id: r.id, current: r.token_hash === s.tokenHash, label: r.label, createdAt: r.created_at, lastSeenAt: r.last_seen_at })) });
  }
  const sm = /^\/api\/sessions\/(\d+|others)$/.exec(p);
  if (sm && m === 'DELETE') {
    // the device in use signs out through /api/auth/logout; here only the others can be ended
    if (sm[1] === 'others') await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(uid, s.tokenHash).run();
    else await env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND rowid = ? AND token_hash != ?').bind(uid, Number(sm[1]), s.tokenHash).run();
    return json({ ok: true });
  }

  // ---- account deletion -----------------------------------------------------------------------------
  if (p === '/api/account/deletion' && m === 'GET') {
    const n = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM posts WHERE user_id = ?1) AS posts, (SELECT COUNT(*) FROM videos WHERE user_id = ?1 AND status != 'deleting') AS videos`).bind(uid).first<{ posts: number; videos: number }>();
    return json({ enabled: deletionEnabled(env), posts: n?.posts ?? 0, videos: n?.videos ?? 0 });
  }
  if (p === '/api/account/delete' && m === 'POST') {
    if (!deletionEnabled(env)) throw new HttpError(403, 'deletion_disabled');
    const b = z.object({ password: z.string().min(1).max(200), confirmUsername: z.string().min(1).max(40) }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    const failed = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?').bind(`del:${uid}`, t - 15 * 60_000).first<{ n: number }>();
    if ((failed?.n ?? 0) >= 5) throw new HttpError(429, 'too_many_attempts');
    const u = await env.DB.prepare('SELECT username_lc, password_hash FROM users WHERE id = ?').bind(uid).first<{ username_lc: string; password_hash: string | null }>();
    // the password is asked again even though the session is valid, and the member types their own username
    if (!u || !(await verifyPassword(b.data.password, u.password_hash))) {
      await env.DB.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind(`del:${uid}`, t).run();
      throw new HttpError(401, 'bad_credentials');
    }
    if (b.data.confirmUsername.trim().toLowerCase() !== u.username_lc) throw new HttpError(400, 'confirmation_mismatch');
    await deleteAccount(env, uid);
    const res = json({ deleted: true });
    res.headers.append('set-cookie', cookieFor(env, null));
    return res;
  }

  return null;
}

/**
 * Remove a member. Their profile, posts, analyses and every media object go. What they wrote in other
 * people's conversations stays, attached to a user row that no longer names anybody ("deleted user").
 * The order matters: first nobody can sign in or see anything, then the storage is emptied.
 */
export async function deleteAccount(env: Env, uid: string) {
  const t = now();
  const who = await env.DB.prepare('SELECT username_lc, email FROM users WHERE id = ?').bind(uid).first<{ username_lc: string | null; email: string | null }>();
  const lc = who?.username_lc;
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(uid),
    env.DB.prepare(`UPDATE posts SET status = 'unpublished', updated_at = ? WHERE user_id = ? AND status = 'published'`).bind(t, uid),
    env.DB.prepare('DELETE FROM follows WHERE follower_id = ?1 OR followee_id = ?1').bind(uid),
  ]);
  for (const p of (await env.DB.prepare('SELECT * FROM posts WHERE user_id = ?').bind(uid).all<any>()).results ?? []) await deletePost(env, p);
  // originals first: deleting one also removes the copies shared with doubles partners
  for (const v of (await env.DB.prepare('SELECT * FROM videos WHERE user_id = ? AND media_id IS NULL').bind(uid).all<VideoRow>()).results ?? []) await deleteVideo(env, v);
  for (const v of (await env.DB.prepare('SELECT * FROM videos WHERE user_id = ?').bind(uid).all<VideoRow>()).results ?? []) await deleteVideo(env, v);
  await env.MEDIA.delete(avatarKey(uid));
  await deleteReelOf(env, uid);
  await deleteListingsOf(env, uid);
  // groups this member owned keep an owner
  const owned = (await env.DB.prepare(`SELECT conversation_id FROM conversation_members WHERE user_id = ? AND role = 'owner' AND state = 'active'`).bind(uid).all<{ conversation_id: string }>()).results ?? [];
  for (const o of owned) {
    await env.DB.prepare(`UPDATE conversation_members SET role = 'owner' WHERE conversation_id = ?1 AND user_id = (SELECT user_id FROM conversation_members WHERE conversation_id = ?1 AND state = 'active' AND user_id != ?2 ORDER BY updated_at LIMIT 1)`)
      .bind(o.conversation_id, uid).run();
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM post_likes WHERE user_id = ?').bind(uid),
    env.DB.prepare(`UPDATE comments SET deleted_at = ?, body = '' WHERE user_id = ? AND deleted_at IS NULL`).bind(t, uid),
    env.DB.prepare('DELETE FROM blocks WHERE blocker_id = ?1 OR blocked_id = ?1').bind(uid),
    env.DB.prepare('DELETE FROM video_shares WHERE owner_id = ?').bind(uid),
    env.DB.prepare('DELETE FROM email_tokens WHERE user_id = ?').bind(uid),
    env.DB.prepare('DELETE FROM email_codes WHERE user_id = ?').bind(uid),
    env.DB.prepare('DELETE FROM outbox WHERE recipient = ?').bind(who?.email ?? ''), // undelivered account mail
    env.DB.prepare('DELETE FROM level_assessments WHERE user_id = ?').bind(uid),
    env.DB.prepare('DELETE FROM user_courts WHERE user_id = ?').bind(uid),
    env.DB.prepare('DELETE FROM login_attempts WHERE key IN (?, ?)').bind(`u:${lc ?? ''}`, `del:${uid}`),
    env.DB.prepare(`UPDATE games SET status = 'cancelled', updated_at = ? WHERE organizer_id = ? AND status = 'open'`).bind(t, uid),
    env.DB.prepare(`UPDATE games SET updated_at = ? WHERE status = 'open' AND id IN (SELECT game_id FROM game_players WHERE user_id = ?)`).bind(t, uid),
    env.DB.prepare(`DELETE FROM game_players WHERE user_id = ?`).bind(uid),
    env.DB.prepare(`UPDATE conversation_members SET state = 'left', role = 'member', updated_at = ? WHERE user_id = ?`).bind(t, uid),
    // the row stays as the author of messages; nothing in it identifies the person any more
    env.DB.prepare(`UPDATE users SET username = NULL, username_lc = NULL, password_hash = NULL, email = NULL, email_verified_at = NULL, display_name = NULL, city = NULL, age = NULL,
        gender = NULL, hand = NULL, style = NULL, visibility_json = NULL, is_private = 0, avatar_rev = NULL, token_hash = ?, deleted_at = ? WHERE id = ?`).bind(`deleted:${uid}`, t, uid),
  ]);
  logSafe('account.deleted', {});
}
