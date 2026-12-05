// Accounts, profile, court directory and level assessment.
import { z } from 'zod';
import type { Session } from './auth';
import type { Env } from './env';
import { HttpError, json, newId, now, readJson } from './lib';
import { mailConfigured } from './mail';
import { estimateLevel, validAnswers } from '../shared/level';
import { avatarUrl, deletionEnabled, relationship, socialCounts } from './social';
import { publishedReelFor } from './reels';
import { isAdmin } from './venues';

export const VISIBLE_FIELDS = ['city', 'age', 'gender', 'hand', 'style', 'level', 'courts', 'videoCount'] as const;
const DEFAULT_VISIBILITY: Record<(typeof VISIBLE_FIELDS)[number], boolean> = { city: true, age: false, gender: false, hand: false, style: true, level: true, courts: true, videoCount: false };
/** Stored at registration: the details a new member must give are hidden from other members until they choose otherwise. */
export const privateDefaults = { age: false, gender: false, hand: false };
const Profile = z.object({
  displayName: z.string().trim().min(1).max(40),
  city: z.string().trim().max(40).nullable().default(null),
  age: z.number().int().min(8).max(99).nullable().default(null),
  gender: z.enum(['female', 'male', 'other']).nullable().default(null),
  hand: z.enum(['right', 'left']).nullable().default(null),
  style: z.enum(['attack', 'defense', 'allround']).nullable().default(null),
  visibility: z.partialRecord(z.enum(VISIBLE_FIELDS), z.boolean()).optional(),
  courtIds: z.array(z.string().max(40)).max(8).default([]),
});

interface UserRow {
  id: string; username: string | null; password_hash: string | null; email: string | null; email_verified_at: number | null;
  display_name: string | null; city: string | null; age: number | null; gender: string | null; hand: string | null; style: string | null;
  visibility_json: string | null; registered_at: number | null; is_private: number; avatar_rev: number | null; deleted_at: number | null;
}
const visibilityOf = (u: UserRow) => ({ ...DEFAULT_VISIBILITY, ...(u.visibility_json ? JSON.parse(u.visibility_json) : {}) }) as typeof DEFAULT_VISIBILITY;

export async function latestLevel(env: Env, userId: string) {
  const r = await env.DB.prepare('SELECT level, result_json, created_at FROM level_assessments WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').bind(userId).first<{ level: number; result_json: string; created_at: number }>();
  return r ? { ...JSON.parse(r.result_json), level: r.level, assessedAt: r.created_at } : null;
}
async function courtsOf(env: Env, userId: string) {
  return (await env.DB.prepare('SELECT c.id, c.name, c.city FROM user_courts uc JOIN courts c ON c.id = uc.court_id WHERE uc.user_id = ? ORDER BY c.name').bind(userId).all()).results ?? [];
}
/** Uploads by this user; shared copies of somebody else's video are not uploads. */
const videoCount = async (env: Env, userId: string) =>
  (await env.DB.prepare(`SELECT COUNT(*) AS n FROM videos WHERE user_id = ? AND media_id IS NULL AND status NOT IN ('uploading', 'deleting')`).bind(userId).first<{ n: number }>())?.n ?? 0;

export async function me(env: Env, s: Session) {
  const u = (await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(s.userId).first<UserRow>())!;
  return {
    id: u.id, registered: !!u.username, username: u.username, displayName: u.display_name ?? u.username,
    email: u.email, emailVerified: !!u.email_verified_at, mailAvailable: mailConfigured(env),
    // a new address that is waiting for its code; the current one stays in use until then
    pendingEmail: (await env.DB.prepare('SELECT email FROM email_codes WHERE user_id = ? AND expires_at > ?').bind(u.id, now()).first<{ email: string }>())?.email ?? null,
    city: u.city, age: u.age, gender: u.gender, hand: u.hand, style: u.style, visibility: visibilityOf(u),
    level: await latestLevel(env, u.id), courts: await courtsOf(env, u.id), videoCount: await videoCount(env, u.id),
    isPrivate: !!u.is_private, avatarUrl: avatarUrl(u.username, u.avatar_rev), social: await socialCounts(env, u.id), deletionEnabled: deletionEnabled(env),
    isAdmin: await isAdmin(env, u.id),
  };
}

/** Profile, community profile, court directory and level. The caller has a verified session (see the gate in api.ts). */
export async function routeAccount(req: Request, env: Env, p: string, m: string, s: Session, url: URL): Promise<Response | null> {
  if (p === '/api/profile' && m === 'PUT') {
    const b = Profile.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_profile', b.error.issues[0].path.join('.'));
    const d = b.data;
    const ids = [...new Set(d.courtIds)];
    if (ids.length) {
      const ok = (await env.DB.prepare(`SELECT id FROM courts WHERE id IN (${ids.map(() => '?').join(',')}) AND (status = 'active' OR (status = 'suggested' AND suggested_by = ?))`).bind(...ids, s.userId).all()).results ?? [];
      if (ok.length !== ids.length) throw new HttpError(400, 'unknown_court');
    }
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET display_name = ?, city = ?, age = ?, gender = ?, hand = ?, style = ?, visibility_json = ? WHERE id = ?')
        .bind(d.displayName, d.city || null, d.age, d.gender, d.hand, d.style, JSON.stringify(d.visibility ?? {}), s.userId),
      env.DB.prepare('DELETE FROM user_courts WHERE user_id = ?').bind(s.userId),
      ...ids.map((id) => env.DB.prepare('INSERT INTO user_courts (user_id, court_id) VALUES (?, ?)').bind(s.userId, id)),
    ]);
    return json(await me(env, s));
  }

  const um = /^\/api\/users\/([^/]{3,24})$/.exec(p);
  if (um && m === 'GET') {
    const u = await env.DB.prepare('SELECT * FROM users WHERE username_lc = ?').bind(decodeURIComponent(um[1]).toLowerCase()).first<UserRow>();
    // somebody who blocked the viewer does not exist for them
    const rel = u && !u.deleted_at ? await relationship(env, s.userId, u) : null;
    if (!u || !rel) throw new HttpError(404, 'not_found');
    const c = await socialCounts(env, u.id);
    const head = {
      username: u.username, displayName: u.display_name ?? u.username, avatarUrl: avatarUrl(u.username, u.avatar_rev), isPrivate: !!u.is_private,
      ...rel, counts: { followers: c.followers, following: c.following, posts: c.posts },
    };
    // a private profile shows a stranger its name, picture and counts, and nothing else
    if (!rel.canSeePosts && !rel.isMe) return json({ ...head, restricted: true, reel: null, city: null, age: null, gender: null, hand: null, style: null, level: null, courts: null, videoCount: null });
    // the community profile: only what the member chose to show; never e-mail, analyses or account details
    const vis = visibilityOf(u);
    const lvl = vis.level ? await latestLevel(env, u.id) : null;
    return json({
      ...head, restricted: false,
      // the finished reel only: never its sources, its draft or the analyses behind it
      reel: await publishedReelFor(env, u.id, s.userId),
      city: vis.city ? u.city : null, age: vis.age ? u.age : null, gender: vis.gender ? u.gender : null, hand: vis.hand ? u.hand : null, style: vis.style ? u.style : null,
      level: lvl ? { level: lvl.level, source: lvl.source } : null,
      courts: vis.courts ? await courtsOf(env, u.id) : null,
      videoCount: vis.videoCount ? await videoCount(env, u.id) : null,
    });
  }

  if (p === '/api/courts' && m === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 40);
    const like = `%${q.replace(/[%_]/g, '')}%`;
    const rows = await env.DB.prepare(`SELECT id, name, city, status FROM courts WHERE (status = 'active' OR (status = 'suggested' AND suggested_by = ?)) AND (name LIKE ? OR IFNULL(city, '') LIKE ?) ORDER BY status, name LIMIT 30`).bind(s.userId, like, like).all();
    return json({ courts: rows.results ?? [] });
  }
  if (p === '/api/courts/suggest' && m === 'POST') {
    const b = z.object({ name: z.string().trim().min(2).max(60), city: z.string().trim().max(40).optional() }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_court');
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM courts WHERE suggested_by = ? AND status = 'suggested'`).bind(s.userId).first<{ n: number }>();
    if ((n?.n ?? 0) >= 10) throw new HttpError(429, 'too_many_suggestions');
    const dup = await env.DB.prepare(`SELECT id, name, city, status FROM courts WHERE lower(name) = lower(?) AND (status = 'active' OR suggested_by = ?)`).bind(b.data.name, s.userId).first();
    if (dup) return json({ court: dup });
    const id = newId('c_');
    // visible only to the member who suggested it until it is approved in the maintained list
    await env.DB.prepare(`INSERT INTO courts (id, name, city, status, suggested_by, created_at) VALUES (?, ?, ?, 'suggested', ?, ?)`).bind(id, b.data.name, b.data.city || null, s.userId, now()).run();
    return json({ court: { id, name: b.data.name, city: b.data.city || null, status: 'suggested' } }, 201);
  }

  if (p === '/api/level' && m === 'POST') {
    const answers = ((await readJson(req)) as { answers?: unknown }).answers;
    if (!validAnswers(answers)) throw new HttpError(400, 'invalid_answers');
    const r = estimateLevel(answers);
    await env.DB.prepare('INSERT INTO level_assessments (id, user_id, answers_json, level, result_json, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(newId('l_'), s.userId, JSON.stringify(answers), r.level, JSON.stringify(r), now()).run();
    return json({ level: await latestLevel(env, s.userId) });
  }
  if (p === '/api/level' && m === 'GET') return json({ level: await latestLevel(env, s.userId) });

  return null;
}
