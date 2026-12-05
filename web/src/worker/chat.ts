// Direct and group conversations, message requests, blocking, reports, and the "קובעים משחק" card.
//
// Every endpoint resolves the caller's membership row first; nothing about a conversation is returned
// without one. Transport is plain request/response over D1 with id cursors (see docs/community.md).
import { z } from 'zod';
import type { Session } from './auth';
import type { Env } from './env';
import { HttpError, json, logSafe, newId, now, readJson, signPath } from './lib';
import { israelToUtc } from '../shared/time';
import { canSeeSql, dropFollowsBetween } from './social';
import { listingCards, listingVisible } from './market';
import { venueOfConversation, venueView } from './venues';

const PAGE = 30;
const MAX_GROUP = 30;
const PENDING_LIMIT = 3; // messages a sender may leave before a first-contact request is accepted

type MemberState = 'active' | 'requested' | 'invited' | 'declined' | 'left' | 'removed';
interface Member { conversation_id: string; user_id: string; role: 'owner' | 'member'; state: MemberState; last_read_id: number; kind: 'direct' | 'group'; title: string | null }
interface U { id: string; username: string; name: string }

const Body = z.string().trim().min(1).max(2000);
const Usernames = z.array(z.string().min(3).max(24)).max(20);
const GameIn = z.object({
  courtId: z.string().max(40).default(''), startsAt: z.string().max(20), capacity: z.number().int().min(2).max(12).default(4), note: z.string().trim().max(200).default(''),
  courtNo: z.string().trim().max(12).nullable().default(null), level: z.string().trim().max(24).nullable().default(null),
});

const userByName = (env: Env, username: string) =>
  env.DB.prepare('SELECT id, username, IFNULL(display_name, username) AS name FROM users WHERE username_lc = ?').bind(username.trim().toLowerCase()).first<U>();
const blockedEither = async (env: Env, a: string, b: string) =>
  !!(await env.DB.prepare('SELECT 1 FROM blocks WHERE (blocker_id = ?1 AND blocked_id = ?2) OR (blocker_id = ?2 AND blocked_id = ?1)').bind(a, b).first());

/** The caller's membership, or 404: a conversation one is not part of does not exist for them. */
async function membership(env: Env, convId: string, uid: string, allow: MemberState[] = ['active']): Promise<Member> {
  const m = await env.DB.prepare(`SELECT m.conversation_id, m.user_id, m.role, m.state, m.last_read_id, c.kind, c.title FROM conversation_members m JOIN conversations c ON c.id = m.conversation_id
      WHERE m.conversation_id = ? AND m.user_id = ?`).bind(convId, uid).first<Member>();
  if (!m || !allow.includes(m.state)) throw new HttpError(404, 'not_found');
  return m;
}
const peerOf = (env: Env, convId: string, uid: string) =>
  env.DB.prepare(`SELECT m.user_id AS id, m.state, u.username, IFNULL(u.display_name, u.username) AS name FROM conversation_members m JOIN users u ON u.id = m.user_id
      WHERE m.conversation_id = ? AND m.user_id != ?`).bind(convId, uid).first<{ id: string; state: MemberState; username: string; name: string }>();

async function insertMessage(env: Env, convId: string, uid: string, kind: 'text' | 'post' | 'game' | 'system', body: string, refId: string | null = null): Promise<number> {
  const t = now();
  const r = await env.DB.prepare('INSERT INTO messages (conversation_id, user_id, kind, body, ref_id, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(convId, uid, kind, body, refId, t).run();
  const id = Number(r.meta.last_row_id);
  await env.DB.batch([
    env.DB.prepare('UPDATE conversations SET last_message_at = ? WHERE id = ?').bind(t, convId),
    env.DB.prepare('UPDATE conversation_members SET last_read_id = MAX(last_read_id, ?) WHERE conversation_id = ? AND user_id = ?').bind(id, convId, uid),
  ]);
  return id;
}

async function throttleMessages(env: Env, uid: string) {
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE user_id = ? AND created_at > ?').bind(uid, now() - 60_000).first<{ n: number }>();
  if ((n?.n ?? 0) >= 30) throw new HttpError(429, 'too_many_messages');
}

/** What may be sent in a direct conversation right now. */
async function assertCanSendDirect(env: Env, convId: string, uid: string) {
  const peer = await peerOf(env, convId, uid);
  // a deleted account keeps its old messages in the conversation but cannot be written to
  if (!peer || !peer.username || (await blockedEither(env, uid, peer.id))) throw new HttpError(403, 'cannot_message');
  if (peer.state === 'declined') throw new HttpError(403, 'cannot_message');
  if (peer.state === 'requested') {
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM messages WHERE conversation_id = ? AND user_id = ?').bind(convId, uid).first<{ n: number }>();
    if ((n?.n ?? 0) >= PENDING_LIMIT) throw new HttpError(409, 'request_pending');
  }
}

async function gameViews(env: Env, uid: string, where: string, ...binds: unknown[]) {
  const rows = (await env.DB.prepare(`SELECT g.*, c.name AS court_name, c.city AS court_city, o.username AS org_username, IFNULL(o.display_name, o.username) AS org_name
      FROM games g JOIN courts c ON c.id = g.court_id JOIN users o ON o.id = g.organizer_id WHERE ${where}`).bind(...binds).all<any>()).results ?? [];
  if (!rows.length) return [];
  const players = (await env.DB.prepare(`SELECT gp.game_id, gp.user_id, u.username, IFNULL(u.display_name, u.username) AS name FROM game_players gp JOIN users u ON u.id = gp.user_id
      WHERE gp.game_id IN (${rows.map(() => '?').join(',')}) ORDER BY gp.joined_at`).bind(...rows.map((g) => g.id)).all<any>()).results ?? [];
  return rows.map((g) => {
    const ps = players.filter((p) => p.game_id === g.id);
    return {
      id: g.id, court: { id: g.court_id, name: g.court_name, city: g.court_city }, startsAt: g.starts_at, capacity: g.capacity, note: g.note, status: g.status as 'open' | 'cancelled',
      // open | full | expired | cancelled: what the card shows; `status` keeps its two values for older clients
      state: g.status === 'cancelled' ? 'cancelled' : g.starts_at < Date.now() ? 'expired' : ps.length >= g.capacity ? 'full' : 'open', courtNo: g.court_no ?? null, level: g.level ?? null,
      organizer: { username: g.org_username, name: g.org_name }, isOrganizer: g.organizer_id === uid,
      players: ps.map((p) => ({ username: p.username, name: p.name })), joined: ps.some((p) => p.user_id === uid), left: Math.max(0, g.capacity - ps.length), updatedAt: g.updated_at,
    };
  });
}

/** Only somebody who may see a post can share it; a post they cannot see does not exist for them. */
const canShare = async (env: Env, postId: string, uid: string) =>
  !!(await env.DB.prepare(`SELECT 1 FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?2 AND p.status = 'published' AND ${canSeeSql('?1')}`).bind(uid, postId).first());

/** Feed posts shared into a conversation, as this viewer is allowed to see them now. */
async function sharedPosts(env: Env, uid: string, ids: string[]) {
  const out: Record<string, unknown> = {};
  if (!ids.length) return out;
  const rows = (await env.DB.prepare(`SELECT p.id, p.caption, p.duration, IFNULL(u.display_name, u.username) AS name FROM posts p JOIN users u ON u.id = p.user_id
      WHERE p.id IN (${ids.map(() => '?').join(',')}) AND p.status = 'published' AND ${canSeeSql(`?${ids.length + 1}`)}`)
    .bind(...ids, uid).all<any>()).results ?? [];
  for (const r of rows) out[r.id] = { id: r.id, caption: r.caption, duration: r.duration, author: r.name, posterUrl: await signPath(env.URL_SIGNING_SECRET, 'GET', `/pm/${r.id}/${uid}/poster.jpg`, 3600) };
  return out; // a post that is unpublished, deleted, blocked or behind a private profile is simply absent: the client shows "not available", with no caption, author or picture
}

async function freeGamePlaces(env: Env, convId: string, userId: string) {
  const t = now();
  await env.DB.batch([
    env.DB.prepare(`UPDATE games SET updated_at = ? WHERE conversation_id = ? AND status = 'open' AND id IN (SELECT game_id FROM game_players WHERE user_id = ?)`).bind(t, convId, userId),
    env.DB.prepare(`DELETE FROM game_players WHERE user_id = ? AND game_id IN (SELECT id FROM games WHERE conversation_id = ? AND status = 'open')`).bind(userId, convId),
  ]);
}

async function inviteAll(env: Env, convId: string, inviter: string, usernames: string[]) {
  const skipped: string[] = [];
  const t = now();
  for (const name of [...new Set(usernames.map((u) => u.trim().toLowerCase()))]) {
    const u = await userByName(env, name);
    if (!u || u.id === inviter || (await blockedEither(env, inviter, u.id))) { skipped.push(name); continue; }
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM conversation_members WHERE conversation_id = ? AND state IN ('active', 'invited')`).bind(convId).first<{ n: number }>();
    if ((n?.n ?? 0) >= MAX_GROUP) { skipped.push(name); continue; }
    // someone already in the group, or already invited, keeps their state; anyone else gets a fresh invitation
    await env.DB.prepare(`INSERT INTO conversation_members (conversation_id, user_id, role, state, invited_by, updated_at) VALUES (?, ?, 'member', 'invited', ?, ?)
        ON CONFLICT (conversation_id, user_id) DO UPDATE SET state = 'invited', invited_by = excluded.invited_by, updated_at = excluded.updated_at
        WHERE conversation_members.state IN ('declined', 'left', 'removed')`).bind(convId, u.id, inviter, t).run();
  }
  return skipped;
}

export async function routeChat(req: Request, env: Env, p: string, m: string, s: Session, url: URL): Promise<Response | null> {
  if (!/^\/api\/(chat|games|blocks|reports)(\/|$)/.test(p)) return null;
  if (!s.account) throw new HttpError(403, 'account_required');
  const uid = s.userId;

  // ---- overview ------------------------------------------------------------------------------------
  if (p === '/api/chat/unread' && m === 'GET') {
    const r = await env.DB.prepare(`SELECT
        (SELECT COUNT(*) FROM messages x JOIN conversation_members mm ON mm.conversation_id = x.conversation_id
           WHERE mm.user_id = ?1 AND mm.state = 'active' AND mm.muted = 0 AND x.id > mm.last_read_id AND x.user_id != ?1 AND x.deleted_at IS NULL) AS unread,
        (SELECT COUNT(*) FROM conversation_members mm WHERE mm.user_id = ?1 AND mm.state IN ('requested', 'invited')) AS requests`).bind(uid).first<{ unread: number; requests: number }>();
    return json({ unread: r?.unread ?? 0, requests: r?.requests ?? 0 });
  }
  if (p === '/api/chat' && m === 'GET') {
    const rows = (await env.DB.prepare(`SELECT c.id, c.kind, c.title, c.last_message_at, mm.state, mm.role,
        (SELECT COUNT(*) FROM messages x WHERE x.conversation_id = c.id AND x.id > mm.last_read_id AND x.user_id != ?1 AND x.deleted_at IS NULL) AS unread,
        (SELECT json_object('kind', x.kind, 'body', x.body, 'mine', x.user_id = ?1) FROM messages x WHERE x.conversation_id = c.id AND x.deleted_at IS NULL ORDER BY x.id DESC LIMIT 1) AS last,
        (SELECT json_object('username', u.username, 'name', IFNULL(u.display_name, u.username), 'id', u.id) FROM conversation_members o JOIN users u ON u.id = o.user_id
           WHERE o.conversation_id = c.id AND o.user_id != ?1 AND c.kind = 'direct' LIMIT 1) AS peer,
        (SELECT IFNULL(u.display_name, u.username) FROM users u WHERE u.id = mm.invited_by) AS inviter,
        (SELECT COUNT(*) FROM conversation_members o WHERE o.conversation_id = c.id AND o.state = 'active') AS members_n,
        mm.muted,
        (SELECT json_object('id', cc.id, 'name', cc.name, 'city', cc.city, 'closed', cc.closed_at IS NOT NULL) FROM venue_communities vc JOIN courts cc ON cc.id = vc.court_id WHERE vc.conversation_id = c.id) AS venue
        FROM conversation_members mm JOIN conversations c ON c.id = mm.conversation_id
        WHERE mm.user_id = ?1 AND mm.state IN ('active', 'requested', 'invited')
        ORDER BY c.last_message_at DESC LIMIT 100`).bind(uid).all<any>()).results ?? [];
    const blocked = new Set(((await env.DB.prepare('SELECT blocked_id FROM blocks WHERE blocker_id = ?').bind(uid).all<{ blocked_id: string }>()).results ?? []).map((b) => b.blocked_id));
    const list = rows.map((r) => {
      const peer = r.peer ? JSON.parse(r.peer) : null;
      if (peer && blocked.has(peer.id)) return null; // a conversation with someone I blocked is hidden
      const invited = r.state === 'invited';
      const last = r.last && !invited ? JSON.parse(r.last) : null; // an invitation does not reveal the group's messages
      return {
        id: r.id, kind: r.kind, title: r.kind === 'group' ? r.title : peer?.name, peer: peer ? { username: peer.username, name: peer.name } : null,
        state: r.state, role: r.role, unread: r.state === 'active' ? r.unread : 0, inviter: invited ? r.inviter : null, members: r.kind === 'group' ? r.members_n : null,
        venue: r.venue ? ((v: { id: string; name: string; city: string | null; closed: unknown }) => ({ ...v, closed: !!v.closed }))(JSON.parse(r.venue)) : null, muted: !!r.muted, // SQLite hands the flag over as 0 or 1
        last: last ? { kind: last.kind, body: last.kind === 'text' ? String(last.body).slice(0, 80) : '', mine: !!last.mine } : null, at: r.last_message_at,
      };
    }).filter(Boolean);
    return json({ conversations: list });
  }

  // ---- starting conversations --------------------------------------------------------------------
  if (p === '/api/chat/direct' && m === 'POST') {
    const b = z.object({ username: z.string().min(3).max(24), body: Body.optional(), postId: z.string().regex(/^p_[a-z0-9]+$/).optional(), listingId: z.string().regex(/^l_[a-z0-9]+$/).optional() }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    const target = await userByName(env, b.data.username);
    if (!target) throw new HttpError(404, 'user_not_found');
    if (target.id === uid) throw new HttpError(400, 'self');
    if (await blockedEither(env, uid, target.id)) throw new HttpError(403, 'cannot_message');
    const key = [uid, target.id].sort().join(':');
    const t = now();
    let conv = await env.DB.prepare('SELECT id FROM conversations WHERE direct_key = ?').bind(key).first<{ id: string }>();
    if (!conv) {
      const day = await env.DB.prepare(`SELECT COUNT(*) AS n FROM conversations WHERE created_by = ? AND kind = 'direct' AND created_at > ?`).bind(uid, t - 24 * 3600_000).first<{ n: number }>();
      if ((day?.n ?? 0) >= 20) throw new HttpError(429, 'too_many_requests');
      const id = newId('t_');
      try {
        await env.DB.batch([
          env.DB.prepare(`INSERT INTO conversations (id, kind, direct_key, created_by, created_at, last_message_at) VALUES (?, 'direct', ?, ?, ?, ?)`).bind(id, key, uid, t, t),
          env.DB.prepare(`INSERT INTO conversation_members (conversation_id, user_id, role, state, updated_at) VALUES (?, ?, 'member', 'active', ?)`).bind(id, uid, t),
          // first contact is a request: the recipient decides whether the conversation exists for them
          env.DB.prepare(`INSERT INTO conversation_members (conversation_id, user_id, role, state, invited_by, updated_at) VALUES (?, ?, 'member', 'requested', ?, ?)`).bind(id, target.id, uid, t),
        ]);
        conv = { id };
      } catch {
        conv = await env.DB.prepare('SELECT id FROM conversations WHERE direct_key = ?').bind(key).first<{ id: string }>(); // both opened it at once
        if (!conv) throw new HttpError(409, 'conflict');
      }
    }
    const mine = await membership(env, conv.id, uid, ['active', 'requested', 'declined']);
    // answering someone who wrote first accepts their request
    if (mine.state !== 'active') await env.DB.prepare(`UPDATE conversation_members SET state = 'active', updated_at = ? WHERE conversation_id = ? AND user_id = ?`).bind(t, conv.id, uid).run();
    if (b.data.body || b.data.postId || b.data.listingId) {
      await assertCanSendDirect(env, conv.id, uid);
      await throttleMessages(env, uid);
      if (b.data.listingId) {
        // "contact the seller": an ordinary message that carries the listing, under the same request and block rules
        if (!(await listingVisible(env, b.data.listingId, uid))) throw new HttpError(404, 'listing_not_found');
        await insertMessage(env, conv.id, uid, 'text', b.data.body ?? '', b.data.listingId);
      } else if (b.data.postId) {
        if (!(await canShare(env, b.data.postId, uid))) throw new HttpError(404, 'post_not_found');
        await insertMessage(env, conv.id, uid, 'post', b.data.body ?? '', b.data.postId);
      } else await insertMessage(env, conv.id, uid, 'text', b.data.body!);
    }
    return json({ id: conv.id }, 201);
  }
  if (p === '/api/chat/groups' && m === 'POST') {
    const b = z.object({ title: z.string().trim().min(1).max(60), usernames: Usernames }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    const t = now();
    const day = await env.DB.prepare(`SELECT COUNT(*) AS n FROM conversations WHERE created_by = ? AND kind = 'group' AND created_at > ?`).bind(uid, t - 24 * 3600_000).first<{ n: number }>();
    if ((day?.n ?? 0) >= 10) throw new HttpError(429, 'too_many_requests');
    const id = newId('t_');
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO conversations (id, kind, title, created_by, created_at, last_message_at) VALUES (?, 'group', ?, ?, ?, ?)`).bind(id, b.data.title, uid, t, t),
      env.DB.prepare(`INSERT INTO conversation_members (conversation_id, user_id, role, state, updated_at) VALUES (?, ?, 'owner', 'active', ?)`).bind(id, uid, t),
    ]);
    const skipped = await inviteAll(env, id, uid, b.data.usernames);
    await insertMessage(env, id, uid, 'system', 'created');
    return json({ id, skipped }, 201);
  }

  // ---- blocking and reports ----------------------------------------------------------------------
  if (p === '/api/blocks' && m === 'GET') {
    const rows = (await env.DB.prepare('SELECT u.username, IFNULL(u.display_name, u.username) AS name FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC').bind(uid).all()).results ?? [];
    return json({ blocked: rows });
  }
  if (p === '/api/blocks' && m === 'POST') {
    const target = await userByName(env, String(((await readJson(req)) as { username?: unknown }).username ?? ''));
    if (!target || target.id === uid) throw new HttpError(404, 'user_not_found');
    const t = now();
    const key = [uid, target.id].sort().join(':');
    await env.DB.batch([
      env.DB.prepare('INSERT INTO blocks (blocker_id, blocked_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING').bind(uid, target.id, t),
      dropFollowsBetween(env, uid, target.id), // neither keeps following the other; unblocking does not bring it back
      // a pending request from them is declined, and what they already sent stops counting as unread
      env.DB.prepare(`UPDATE conversation_members SET state = CASE WHEN state = 'requested' THEN 'declined' ELSE state END,
          last_read_id = (SELECT IFNULL(MAX(id), 0) FROM messages WHERE conversation_id = conversation_members.conversation_id), updated_at = ?
          WHERE user_id = ? AND conversation_id = (SELECT id FROM conversations WHERE direct_key = ?)`).bind(t, uid, key),
    ]);
    return json({ ok: true }, 201);
  }
  const bm = /^\/api\/blocks\/([^/]{3,24})$/.exec(p);
  if (bm && m === 'DELETE') {
    const target = await userByName(env, decodeURIComponent(bm[1]));
    if (target) await env.DB.prepare('DELETE FROM blocks WHERE blocker_id = ? AND blocked_id = ?').bind(uid, target.id).run();
    return json({ ok: true });
  }
  if (p === '/api/reports' && m === 'POST') {
    const b = z.object({ targetType: z.enum(['message', 'user']), targetId: z.string().max(40), reason: z.enum(['privacy', 'abuse', 'spam', 'other']), note: z.string().trim().max(300).optional() }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    let target: string;
    if (b.data.targetType === 'user') {
      const u = await userByName(env, b.data.targetId);
      if (!u || u.id === uid) throw new HttpError(404, 'not_found');
      target = u.id;
    } else {
      // only a message the reporter can actually read
      const msg = await env.DB.prepare('SELECT id, conversation_id FROM messages WHERE id = ?').bind(Number(b.data.targetId) || 0).first<{ id: number; conversation_id: string }>();
      if (!msg) throw new HttpError(404, 'not_found');
      await membership(env, msg.conversation_id, uid, ['active', 'requested']);
      target = String(msg.id);
    }
    await env.DB.prepare(`INSERT INTO flags (id, reporter_id, target_type, target_id, reason, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (reporter_id, target_type, target_id) DO NOTHING`)
      .bind(newId('f_'), uid, b.data.targetType, target, b.data.reason, b.data.note ?? null, now()).run();
    logSafe('flag.created', { type: b.data.targetType, reason: b.data.reason });
    return json({ ok: true }, 201);
  }

  // ---- games ---------------------------------------------------------------------------------------
  const gm = /^\/api\/games\/(g_[a-z0-9]+)(\/join|\/leave|\/cancel)?$/.exec(p);
  if (gm) {
    const game = await env.DB.prepare('SELECT * FROM games WHERE id = ?').bind(gm[1]).first<any>();
    if (!game) throw new HttpError(404, 'not_found');
    await membership(env, game.conversation_id, uid); // leaving or being removed from the chat ends access to its games
    const t = now();
    const view = async () => json({ game: (await gameViews(env, uid, 'g.id = ?', game.id))[0] });
    if (gm[2] === '/join' && m === 'POST') {
      if (game.status !== 'open') throw new HttpError(409, 'game_cancelled');
      if (game.starts_at < t) throw new HttpError(409, 'game_started');
      // one statement decides: the place is taken only if the game is still open and below capacity at that instant,
      // so two people confirming at the same moment cannot both get the last place
      const r = await env.DB.prepare(`INSERT INTO game_players (game_id, user_id, joined_at)
          SELECT ?1, ?2, ?3 WHERE (SELECT COUNT(*) FROM game_players WHERE game_id = ?1) < (SELECT capacity FROM games WHERE id = ?1 AND status = 'open')
          ON CONFLICT (game_id, user_id) DO NOTHING`).bind(game.id, uid, t).run();
      if (!r.meta.changes && !(await env.DB.prepare('SELECT 1 FROM game_players WHERE game_id = ? AND user_id = ?').bind(game.id, uid).first())) throw new HttpError(409, 'game_full');
      await env.DB.prepare('UPDATE games SET updated_at = ? WHERE id = ?').bind(t, game.id).run();
      // said once, by the statement that flips the flag, however many people confirm at the same moment
      const full = await env.DB.prepare(`UPDATE games SET full_announced = 1 WHERE id = ?1 AND full_announced = 0 AND (SELECT COUNT(*) FROM game_players WHERE game_id = ?1) >= capacity`).bind(game.id).run();
      if (full.meta.changes) await insertMessage(env, game.conversation_id, uid, 'system', 'game_full', game.id);
      return view();
    }
    if (gm[2] === '/leave' && m === 'POST') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM game_players WHERE game_id = ? AND user_id = ?').bind(game.id, uid),
        env.DB.prepare('UPDATE games SET updated_at = ?, full_announced = 0 WHERE id = ?').bind(t, game.id),
      ]);
      return view();
    }
    if (game.organizer_id !== uid) throw new HttpError(403, 'not_organizer');
    if (gm[2] === '/cancel' && m === 'POST') {
      if (game.status === 'open') {
        await env.DB.prepare(`UPDATE games SET status = 'cancelled', updated_at = ? WHERE id = ?`).bind(t, game.id).run();
        await insertMessage(env, game.conversation_id, uid, 'system', 'game_cancelled', game.id);
      }
      return view();
    }
    if (!gm[2] && m === 'PATCH') {
      if (game.status !== 'open') throw new HttpError(409, 'game_cancelled');
      const b = GameIn.safeParse(await readJson(req));
      if (!b.success) throw new HttpError(400, 'invalid_game', b.error.issues[0].path.join('.'));
      const at = israelToUtc(b.data.startsAt);
      if (at === null || at < t - 5 * 60_000 || at > t + 366 * 24 * 3600_000) throw new HttpError(400, 'bad_time');
      const home = await venueOfConversation(env, game.conversation_id);
      if (home) b.data.courtId = home.id; // a proposal made in a venue's community stays at that venue
      if (!(await env.DB.prepare(`SELECT 1 FROM courts WHERE id = ? AND status = 'active'`).bind(b.data.courtId).first())) throw new HttpError(400, 'unknown_court');
      // capacity cannot drop below the people already in, checked in the same statement that changes it
      const r = await env.DB.prepare(`UPDATE games SET court_id = ?, starts_at = ?, capacity = ?, note = ?, court_no = ?, level = ?, updated_at = ?
          WHERE id = ? AND status = 'open' AND (SELECT COUNT(*) FROM game_players WHERE game_id = games.id) <= ?`)
        .bind(b.data.courtId, at, b.data.capacity, b.data.note, b.data.courtNo || null, b.data.level || null, t, game.id, b.data.capacity).run();
      if (!r.meta.changes) throw new HttpError(409, 'capacity_below_players');
      await insertMessage(env, game.conversation_id, uid, 'system', 'game_updated', game.id);
      return view();
    }
    throw new HttpError(404, 'not_found');
  }

  // ---- one conversation ---------------------------------------------------------------------------
  const cm = /^\/api\/chat\/(t_[a-z0-9]+)(\/.*)?$/.exec(p);
  if (!cm) throw new HttpError(404, 'not_found');
  const convId = cm[1];
  const sub = cm[2] ?? '';
  const t = now();

  if (sub === '' && m === 'GET') {
    const me = await membership(env, convId, uid, ['active', 'requested', 'invited']);
    const rows = (await env.DB.prepare(`SELECT u.username, IFNULL(u.display_name, u.username) AS name, mm.role, mm.state, mm.user_id FROM conversation_members mm JOIN users u ON u.id = mm.user_id
        WHERE mm.conversation_id = ? AND mm.state IN ('active', 'invited', 'requested') ORDER BY mm.role DESC, name`).bind(convId).all<any>()).results ?? [];
    const peer = me.kind === 'direct' ? rows.find((r) => r.user_id !== uid) : null;
    const venue = me.kind === 'group' ? await venueOfConversation(env, convId) : null;
    const muted = venue ? !!(await env.DB.prepare('SELECT muted FROM conversation_members WHERE conversation_id = ? AND user_id = ?').bind(convId, uid).first<{ muted: number }>())?.muted : false;
    const inviter = me.state !== 'active' ? await env.DB.prepare(`SELECT IFNULL(u.display_name, u.username) AS name FROM conversation_members mm JOIN users u ON u.id = mm.invited_by WHERE mm.conversation_id = ? AND mm.user_id = ?`).bind(convId, uid).first<{ name: string }>() : null;
    return json({
      id: convId, kind: me.kind, title: me.kind === 'group' ? me.title : peer?.name ?? '', state: me.state, role: me.role, inviter: inviter?.name ?? null,
      peer: peer ? { username: peer.username, name: peer.name, state: peer.state, blocked: !!(await env.DB.prepare('SELECT 1 FROM blocks WHERE blocker_id = ? AND blocked_id = ?').bind(uid, peer.user_id).first()) } : null,
      // someone who has only been invited sees how many people are in the group, not who
      // a venue community: the venue card and its quick actions come from the stored venue record
      venue: venue ? venueView(venue) : null, muted,
      members: me.state === 'invited' ? [] : rows.slice(0, venue ? 60 : rows.length).map((r) => ({ username: r.username, name: r.name, role: r.role, state: r.state, me: r.user_id === uid })),
      membersCount: rows.filter((r) => r.state === 'active').length,
    });
  }

  if (sub === '/accept' && m === 'POST') {
    const me = await membership(env, convId, uid, ['requested', 'invited', 'active']);
    if (me.state !== 'active') {
      await env.DB.prepare(`UPDATE conversation_members SET state = 'active', updated_at = ? WHERE conversation_id = ? AND user_id = ?`).bind(t, convId, uid).run();
      if (me.kind === 'group') await insertMessage(env, convId, uid, 'system', 'joined');
    }
    return json({ state: 'active' });
  }
  if (sub === '/decline' && m === 'POST') {
    await membership(env, convId, uid, ['requested', 'invited']);
    await env.DB.prepare(`UPDATE conversation_members SET state = 'declined', updated_at = ? WHERE conversation_id = ? AND user_id = ?`).bind(t, convId, uid).run();
    return json({ state: 'declined' });
  }

  if (sub === '/messages' && m === 'GET') {
    // the recipient of a message request may read it in order to decide; an invited group member may not read the group
    const me = await membership(env, convId, uid, ['active', 'requested']);
    if (me.kind === 'group' && me.state !== 'active') throw new HttpError(404, 'not_found');
    const after = Number(url.searchParams.get('after') ?? 0) || 0;
    const before = Number(url.searchParams.get('before') ?? 0) || 0;
    const rows = after
      ? (await env.DB.prepare(`SELECT x.*, u.username, IFNULL(u.display_name, u.username) AS name FROM messages x JOIN users u ON u.id = x.user_id WHERE x.conversation_id = ? AND x.id > ? ORDER BY x.id LIMIT ${PAGE * 2}`).bind(convId, after).all<any>()).results ?? []
      : ((await env.DB.prepare(`SELECT x.*, u.username, IFNULL(u.display_name, u.username) AS name FROM messages x JOIN users u ON u.id = x.user_id WHERE x.conversation_id = ? AND (? = 0 OR x.id < ?) ORDER BY x.id DESC LIMIT ${PAGE + 1}`).bind(convId, before, before).all<any>()).results ?? []);
    const more = !after && rows.length > PAGE;
    const page = (after ? rows : rows.slice(0, PAGE).reverse());
    const blocked = new Set(((await env.DB.prepare('SELECT blocked_id FROM blocks WHERE blocker_id = ?').bind(uid).all<{ blocked_id: string }>()).results ?? []).map((b) => b.blocked_id));
    const posts = await sharedPosts(env, uid, [...new Set(page.filter((x) => x.kind === 'post' && x.ref_id).map((x) => x.ref_id as string))]);
    // every reader's own right to see a linked listing is checked when they load the messages
    const listings = await listingCards(env, uid, [...new Set(page.filter((x) => x.kind === 'text' && x.ref_id?.startsWith('l_')).map((x) => x.ref_id as string))]);
    const gsince = url.searchParams.get('gsince');
    const gameIds = [...new Set(page.filter((x) => x.kind === 'game' && x.ref_id).map((x) => x.ref_id as string))];
    const games = gsince !== null
      ? await gameViews(env, uid, 'g.conversation_id = ? AND g.updated_at > ?', convId, Number(gsince) || 0)
      : gameIds.length ? await gameViews(env, uid, `g.conversation_id = ? AND g.id IN (${gameIds.map(() => '?').join(',')})`, convId, ...gameIds) : [];
    const peer = me.kind === 'direct' ? await peerOf(env, convId, uid) : null;
    return json({
      messages: page.map((x) => {
        const hidden = blocked.has(x.user_id) || !!x.deleted_at;
        return {
          id: x.id, kind: x.kind, body: hidden ? '' : x.body, hidden, at: x.created_at, mine: x.user_id === uid, author: { username: x.username, name: x.name },
          post: x.kind === 'post' && !hidden ? posts[x.ref_id] ?? { unavailable: true } : undefined,
          listing: x.kind === 'text' && x.ref_id?.startsWith('l_') && !hidden ? listings[x.ref_id] ?? { unavailable: true } : undefined, gameId: x.kind === 'game' || (x.kind === 'system' && x.ref_id) ? x.ref_id : undefined,
        };
      }),
      games, more, state: me.state, peerState: peer?.state ?? null, now: t,
    });
  }

  if (sub === '/messages' && m === 'POST') {
    const me = await membership(env, convId, uid);
    const b = z.object({ body: Body.optional(), postId: z.string().regex(/^p_[a-z0-9]+$/).optional(), listingId: z.string().regex(/^l_[a-z0-9]+$/).optional() }).safeParse(await readJson(req));
    if (!b.success || (!b.data.body && !b.data.postId && !b.data.listingId)) throw new HttpError(400, 'invalid_message');
    if (me.kind === 'direct') await assertCanSendDirect(env, convId, uid);
    else if ((await venueOfConversation(env, convId))?.closed_at) throw new HttpError(403, 'venue_closed'); // the history stays readable
    await throttleMessages(env, uid);
    let id: number;
    if (b.data.listingId) {
      if (!(await listingVisible(env, b.data.listingId, uid))) throw new HttpError(404, 'listing_not_found');
      id = await insertMessage(env, convId, uid, 'text', b.data.body ?? '', b.data.listingId);
    } else if (b.data.postId) {
      // sharing needs the right to see the post; every reader's own right is checked again when they load it
      if (!(await canShare(env, b.data.postId, uid))) throw new HttpError(404, 'post_not_found');
      id = await insertMessage(env, convId, uid, 'post', b.data.body ?? '', b.data.postId);
    } else id = await insertMessage(env, convId, uid, 'text', b.data.body!);
    return json({ id, at: t }, 201);
  }
  if (sub === '/read' && m === 'POST') {
    await membership(env, convId, uid);
    const upTo = Number(((await readJson(req)) as { upTo?: unknown }).upTo) || 0;
    await env.DB.prepare(`UPDATE conversation_members SET last_read_id = MAX(last_read_id, MIN(?, (SELECT IFNULL(MAX(id), 0) FROM messages WHERE conversation_id = ?))) WHERE conversation_id = ? AND user_id = ?`)
      .bind(upTo, convId, convId, uid).run();
    return json({ ok: true });
  }

  if (sub === '/games' && m === 'POST') {
    await membership(env, convId, uid);
    const b = GameIn.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_game', b.error.issues[0].path.join('.'));
    const at = israelToUtc(b.data.startsAt);
    if (at === null || at < t - 5 * 60_000 || at > t + 366 * 24 * 3600_000) throw new HttpError(400, 'bad_time');
    const home = await venueOfConversation(env, convId);
    if (home?.closed_at) throw new HttpError(403, 'venue_closed');
    if (home) b.data.courtId = home.id; // proposed in a venue's community: that venue
    if (!(await env.DB.prepare(`SELECT 1 FROM courts WHERE id = ? AND status = 'active'`).bind(b.data.courtId).first())) throw new HttpError(400, 'unknown_court');
    const id = newId('g_');
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO games (id, conversation_id, organizer_id, court_id, starts_at, capacity, note, court_no, level, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(id, convId, uid, b.data.courtId, at, b.data.capacity, b.data.note, b.data.courtNo || null, b.data.level || null, t, t),
      env.DB.prepare('INSERT INTO game_players (game_id, user_id, joined_at) VALUES (?, ?, ?)').bind(id, uid, t), // the organizer is the first player
    ]);
    await insertMessage(env, convId, uid, 'game', '', id);
    return json({ game: (await gameViews(env, uid, 'g.id = ?', id))[0] }, 201);
  }

  // ---- group membership ------------------------------------------------------------------------------
  if (sub === '/leave' && m === 'POST') {
    const me = await membership(env, convId, uid);
    if (me.kind !== 'group') throw new HttpError(400, 'not_a_group');
    await insertMessage(env, convId, uid, 'system', 'left');
    await env.DB.prepare(`UPDATE conversation_members SET state = 'left', role = 'member', updated_at = ? WHERE conversation_id = ? AND user_id = ?`).bind(t, convId, uid).run();
    await freeGamePlaces(env, convId, uid);
    if (me.role === 'owner') {
      // the group keeps an owner: the member who has been in it longest
      await env.DB.prepare(`UPDATE conversation_members SET role = 'owner' WHERE conversation_id = ?1 AND user_id = (SELECT user_id FROM conversation_members WHERE conversation_id = ?1 AND state = 'active' ORDER BY updated_at LIMIT 1)`).bind(convId).run();
    }
    return json({ state: 'left' });
  }
  if (sub === '' && m === 'PATCH') {
    const me = await membership(env, convId, uid);
    if (me.kind !== 'group' || me.role !== 'owner') throw new HttpError(403, 'not_owner');
    const title = z.string().trim().min(1).max(60).safeParse(((await readJson(req)) as { title?: unknown }).title);
    if (!title.success) throw new HttpError(400, 'invalid_request');
    await env.DB.prepare('UPDATE conversations SET title = ? WHERE id = ?').bind(title.data, convId).run();
    await insertMessage(env, convId, uid, 'system', 'renamed');
    return json({ title: title.data });
  }
  if (sub === '/members' && m === 'POST') {
    const me = await membership(env, convId, uid);
    if (me.kind !== 'group' || me.role !== 'owner') throw new HttpError(403, 'not_owner');
    const b = Usernames.safeParse(((await readJson(req)) as { usernames?: unknown }).usernames);
    if (!b.success) throw new HttpError(400, 'invalid_request');
    return json({ skipped: await inviteAll(env, convId, uid, b.data) });
  }
  const mm = /^\/members\/([^/]{3,24})$/.exec(sub);
  if (mm && m === 'DELETE') {
    const me = await membership(env, convId, uid);
    if (me.kind !== 'group' || me.role !== 'owner') throw new HttpError(403, 'not_owner');
    const target = await userByName(env, decodeURIComponent(mm[1]));
    if (!target || target.id === uid) throw new HttpError(404, 'not_found');
    const r = await env.DB.prepare(`UPDATE conversation_members SET state = 'removed', updated_at = ? WHERE conversation_id = ? AND user_id = ? AND state IN ('active', 'invited')`).bind(t, convId, target.id).run();
    if (!r.meta.changes) throw new HttpError(404, 'not_found');
    await freeGamePlaces(env, convId, target.id);
    await insertMessage(env, convId, uid, 'system', 'removed');
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}
