// Registration, e-mail verification by code, sign-in and sign-out. These are the only API routes that work
// without a verified session; everything else is refused by the gate in api.ts.
import { z } from 'zod';
import { cookieFor, hashPassword, Session, startAccountSession, verifyPassword } from './auth';
import { me, privateDefaults } from './account';
import type { Env } from './env';
import { HttpError, hmacHex, json, logSafe, newId, now, randomToken, readJson, safeEqual, sha256 } from './lib';
import { alreadyRegisteredMail, codeMail, mailConfigured, resetMail, sendMail } from './mail';

export const CODE_TTL_MS = 10 * 60_000;        // a code is valid for ten minutes
export const CODE_MAX_ATTEMPTS = 5;            // guesses against one code; then a new code is needed
export const RESEND_WAIT_MS = 60_000;          // between two codes
export const RESEND_WINDOW_MS = 60 * 60_000;
export const RESEND_MAX = 5;                   // codes per user per hour (the first one included)
const HOUR = 60 * 60_000;

const Password = z.string().min(8).max(200);
const Email = z.string().trim().toLowerCase().email().max(200);
const Register = z.object({
  email: Email, password: Password,
  fullName: z.string().trim().min(2).max(40),
  age: z.number().int().min(8).max(99),
  gender: z.enum(['male', 'female']),
  hand: z.enum(['left', 'right']),
});
const Login = z.object({ email: z.string().trim().min(1).max(200), password: z.string().min(1).max(200), claim: z.boolean().default(false) });

async function throttle(env: Env, key: string, max: number, windowMs: number, code = 'too_many_attempts') {
  const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?').bind(key, now() - windowMs).first<{ n: number }>();
  if ((n?.n ?? 0) >= max) throw new HttpError(429, code);
}
const note = (env: Env, key: string) => env.DB.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind(key, now()).run();
let localRun = false; // tests name their own address so that per-address limits can be exercised
const ipKey = (req: Request, kind: string) => `${kind}:${(localRun && req.headers.get('x-test-ip')) || (req.headers.get('cf-connecting-ip') ?? 'local')}`;

function randomCode(): string {
  const buf = new Uint32Array(1);
  let v: number;
  do { crypto.getRandomValues(buf); v = buf[0]; } while (v >= 4_294_000_000); // no modulo bias
  return String(v % 1_000_000).padStart(6, '0');
}
const codeHash = (env: Env, userId: string, email: string, code: string) => hmacHex(env.URL_SIGNING_SECRET, `email-code:${userId}:${email}:${code}`);

interface CodeRow { user_id: string; email: string; code_hash: string | null; expires_at: number; attempts: number; last_sent_at: number; window_start: number; sent_in_window: number }
const codeRow = (env: Env, userId: string) => env.DB.prepare('SELECT * FROM email_codes WHERE user_id = ?').bind(userId).first<CodeRow>();

/**
 * Issues a fresh code for `email` and mails it. The single row per user is replaced, so the previous code stops
 * working. `redeemable: false` is used when the address already belongs to another account: the owner of the
 * address gets a notice instead of a code, and the caller sees the same answer as for a free address.
 */
async function issueCode(env: Env, userId: string, email: string, redeemable = true): Promise<void> {
  if (!mailConfigured(env)) throw new HttpError(503, 'mail_unavailable');
  const t = now();
  const prev = await codeRow(env, userId);
  let windowStart = t, sent = 1;
  if (prev) {
    const wait = prev.last_sent_at + RESEND_WAIT_MS - t;
    // the pause applies to repeats for one address; correcting a mistyped address is not held up (the hourly limits still count it)
    if (wait > 0 && prev.email === email) throw new HttpError(429, 'resend_wait', String(Math.ceil(wait / 1000)));
    if (t - prev.window_start < RESEND_WINDOW_MS) {
      if (prev.sent_in_window >= RESEND_MAX) throw new HttpError(429, 'too_many_codes');
      windowStart = prev.window_start; sent = prev.sent_in_window + 1;
    }
  }
  await throttle(env, `code:${email}`, 8, HOUR, 'too_many_codes'); // across accounts: one mailbox cannot be flooded
  await note(env, `code:${email}`);
  const code = randomCode();
  await env.DB.prepare(`INSERT INTO email_codes (user_id, email, code_hash, expires_at, attempts, last_sent_at, window_start, sent_in_window) VALUES (?, ?, ?, ?, 0, ?, ?, ?)
      ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0,
        last_sent_at = excluded.last_sent_at, window_start = excluded.window_start, sent_in_window = excluded.sent_in_window`)
    .bind(userId, email, redeemable ? await codeHash(env, userId, email, code) : null, t + CODE_TTL_MS, t, windowStart, sent).run();
  const ok = await sendMail(env, email, redeemable ? codeMail(code, CODE_TTL_MS / 60_000) : alreadyRegisteredMail(env.PUBLIC_BASE_URL));
  if (!ok) {
    // nothing reached the mailbox: the code must not stay redeemable, and the person may try again at once
    await env.DB.prepare('UPDATE email_codes SET code_hash = NULL, last_sent_at = 0 WHERE user_id = ?').bind(userId).run();
    throw new HttpError(502, 'mail_failed');
  }
}

/**
 * A handle for community features (profile link, chat invitations). Latin letters of the name when it has any,
 * otherwise "player" and a number; never derived from the address.
 */
async function freeUsername(env: Env, fullName: string): Promise<string> {
  const latin = fullName.replace(/[^A-Za-z0-9]/g, '').slice(0, 16);
  const base = latin.length >= 3 ? latin : 'player';
  for (let i = 0; i < 8; i++) {
    const name = i === 0 && base !== 'player' ? base : `${base}${Math.floor(1000 + Math.random() * (i < 4 ? 9000 : 9_999_000))}`;
    if (!(await env.DB.prepare('SELECT 1 FROM users WHERE username_lc = ?').bind(name.toLowerCase()).first())) return name;
  }
  return `${base.slice(0, 10)}${randomToken(6).replace(/[^A-Za-z0-9]/g, 'x').toLowerCase()}`;
}

const emailTaken = async (env: Env, email: string, exceptUser: string) =>
  !!(await env.DB.prepare('SELECT 1 FROM users WHERE email = ? AND email_verified_at IS NOT NULL AND id != ?').bind(email, exceptUser).first());

async function status(env: Env, s: Session | null) {
  if (!s || !s.account) {
    // signed out. A legacy device cookie only tells how many analyses registering from this device would keep.
    const n = s ? (await env.DB.prepare(`SELECT COUNT(*) AS n FROM videos WHERE user_id = ? AND status != 'deleting'`).bind(s.userId).first<{ n: number }>())?.n ?? 0 : 0;
    return { state: 'none' as const, deviceAnalyses: n, mailAvailable: mailConfigured(env) };
  }
  if (s.verified) return { state: 'verified' as const, ...(await me(env, s)) };
  const u = await env.DB.prepare('SELECT email, username, display_name FROM users WHERE id = ?').bind(s.userId).first<{ email: string | null; username: string | null; display_name: string | null }>();
  const c = await codeRow(env, s.userId);
  const t = now();
  return {
    state: 'unverified' as const, email: c?.email ?? u?.email ?? null, displayName: u?.display_name ?? u?.username ?? null, mailAvailable: mailConfigured(env),
    codeSent: !!c && c.expires_at > t, resendIn: c ? Math.max(0, Math.ceil((c.last_sent_at + RESEND_WAIT_MS - t) / 1000)) : 0,
  };
}

export async function routeAuth(req: Request, env: Env, p: string, m: string, s: Session | null, url: URL): Promise<Response | null> {
  localRun = env.ENVIRONMENT === 'local';
  if (p === '/api/me' && m === 'GET') return json(await status(env, s));

  // ---- local development and tests only ------------------------------------------------------------
  if (p.startsWith('/api/_local/')) {
    if (env.ENVIRONMENT !== 'local') return null;
    if (p === '/api/_local/outbox' && m === 'GET') {
      const rows = await env.DB.prepare('SELECT recipient, subject, body FROM outbox WHERE recipient = ? ORDER BY id DESC LIMIT 5').bind(url.searchParams.get('to') ?? '').all();
      return json({ mails: rows.results ?? [] });
    }
    // rows as they exist in production from before e-mail sign-in: an anonymous device user, or a username-only account
    if (p === '/api/_local/legacy' && m === 'POST') {
      const b = (await readJson(req)) as { username?: string; password?: string; videoIds?: string[] };
      const id = newId('u_');
      const t = now();
      const token = randomToken();
      if (b.username) {
        await env.DB.prepare('INSERT INTO users (id, token_hash, created_at, last_seen_at, username, username_lc, password_hash, display_name, registered_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(id, `x:${randomToken(18)}`, t, t, b.username, b.username.toLowerCase(), await hashPassword(b.password ?? ''), b.username, t).run();
        for (const v of b.videoIds ?? []) await env.DB.prepare('UPDATE videos SET user_id = ? WHERE id = ?').bind(id, v).run();
        return json({ id }, 201);
      }
      await env.DB.prepare('INSERT INTO users (id, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)').bind(id, await sha256(token), t, t).run();
      for (const v of b.videoIds ?? []) await env.DB.prepare('UPDATE videos SET user_id = ? WHERE id = ?').bind(id, v).run();
      const res = json({ id }, 201);
      res.headers.append('set-cookie', cookieFor(env, token));
      return res;
    }
    // moves the clock of an open code, to test expiry
    if (p === '/api/_local/expire-code' && m === 'POST' && s) {
      await env.DB.prepare('UPDATE email_codes SET expires_at = ?, last_sent_at = 0 WHERE user_id = ?').bind(now() - 1, s.userId).run();
      return json({ ok: true });
    }
    return null;
  }
  if (!p.startsWith('/api/auth/')) return null;

  if (p === '/api/auth/register' && m === 'POST') {
    if (s?.account) throw new HttpError(409, 'already_signed_in');
    const b = Register.safeParse(await readJson(req));
    if (!b.success) {
      const f = String(b.error.issues[0].path[0]);
      throw new HttpError(400, f === 'password' ? 'weak_password' : f === 'email' ? 'invalid_email' : 'invalid_details', f);
    }
    if (!mailConfigured(env)) throw new HttpError(503, 'mail_unavailable');
    const d = b.data;
    await throttle(env, ipKey(req, 'reg'), 10, HOUR);
    await note(env, ipKey(req, 'reg'));
    const t = now();
    const hash = await hashPassword(d.password);
    const username = await freeUsername(env, d.fullName);
    const fields = [username, username.toLowerCase(), hash, d.email, d.fullName, d.age, d.gender, d.hand, JSON.stringify(privateDefaults), t, t] as const;
    let userId: string;
    if (s) {
      // A legacy device user registers: the same row becomes the account, so its analyses stay with it. The
      // device token stops being a credential.
      userId = s.userId;
      const r = await env.DB.prepare(`UPDATE users SET username = ?, username_lc = ?, password_hash = ?, email = ?, email_verified_at = NULL, display_name = ?, age = ?, gender = ?, hand = ?,
          visibility_json = ?, registered_at = ?, pending_since = ?, token_hash = ? WHERE id = ? AND password_hash IS NULL`).bind(...fields, `x:${randomToken(18)}`, userId).run();
      if (!r.meta.changes) throw new HttpError(409, 'already_signed_in');
    } else {
      userId = newId('u_');
      await env.DB.prepare(`INSERT INTO users (username, username_lc, password_hash, email, display_name, age, gender, hand, visibility_json, registered_at, pending_since, id, token_hash, created_at, last_seen_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(...fields, userId, `x:${randomToken(18)}`, t, t).run();
    }
    // Same answer whether or not the address already has an account; its owner is told by mail instead.
    await issueCode(env, userId, d.email, !(await emailTaken(env, d.email, userId)));
    const res = json(await status(env, { userId, account: true, verified: false, tokenHash: '' }), 201);
    res.headers.append('set-cookie', await startAccountSession(env, userId, req));
    logSafe('account.registration_started', { userId });
    return res;
  }

  if (p === '/api/auth/login' && m === 'POST') {
    const b = Login.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    const ident = b.data.email.toLowerCase();
    await throttle(env, `u:${ident}`, 8, 15 * 60_000);
    await throttle(env, ipKey(req, 'ip'), 40, 15 * 60_000);
    // By e-mail: the verified account for that address, else the newest registration still waiting for its code.
    // Without "@": an account from before e-mail sign-in that has not verified an address yet, by its username.
    const u = ident.includes('@')
      ? await env.DB.prepare(`SELECT id, password_hash, email_verified_at FROM users WHERE email = ? AND password_hash IS NOT NULL ORDER BY (email_verified_at IS NOT NULL) DESC, registered_at DESC LIMIT 1`).bind(ident).first<{ id: string; password_hash: string; email_verified_at: number | null }>()
      : await env.DB.prepare(`SELECT id, password_hash, email_verified_at FROM users WHERE username_lc = ? AND email_verified_at IS NULL AND pending_since IS NULL`).bind(ident).first<{ id: string; password_hash: string; email_verified_at: number | null }>();
    if (!u || !(await verifyPassword(b.data.password, u.password_hash))) {
      await note(env, `u:${ident}`);
      await note(env, ipKey(req, 'ip'));
      throw new HttpError(401, 'bad_credentials');
    }
    let claimed = 0;
    if (s && !s.account && s.userId !== u.id && b.data.claim) {
      // The device cookie is the proof of ownership: only what this device's legacy user owns moves.
      const r = await env.DB.batch([
        env.DB.prepare('UPDATE videos SET user_id = ? WHERE user_id = ?').bind(u.id, s.userId),
        env.DB.prepare('UPDATE video_shares SET owner_id = ? WHERE owner_id = ?').bind(u.id, s.userId),
        env.DB.prepare('UPDATE video_shares SET accepted_by = ? WHERE accepted_by = ?').bind(u.id, s.userId),
        env.DB.prepare('UPDATE videos SET shared_by = ? WHERE shared_by = ?').bind(u.id, s.userId),
      ]);
      claimed = r[0].meta.changes ?? 0;
    }
    if (s?.account) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(s.tokenHash).run();
    const next: Session = { userId: u.id, account: true, verified: !!u.email_verified_at, tokenHash: '' };
    if (!next.verified && ident.includes('@')) {
      // coming back to an unfinished registration: send a code if none is open; limits apply silently
      const c = await codeRow(env, u.id);
      if (!c || c.expires_at <= now()) await issueCode(env, u.id, ident, !(await emailTaken(env, ident, u.id))).catch(() => undefined);
    }
    const res = json({ ...(await status(env, next)), claimed });
    res.headers.append('set-cookie', await startAccountSession(env, u.id, req));
    return res;
  }

  if (p === '/api/auth/logout' && m === 'POST') {
    if (s?.account) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(s.tokenHash).run();
    const res = json({ ok: true });
    if (s?.account) res.headers.append('set-cookie', cookieFor(env, null));
    return res;
  }

  // ---- the code ---------------------------------------------------------------------------------------
  if (p === '/api/auth/code' && m === 'POST') {
    if (!s?.account) throw new HttpError(401, 'sign_in_required');
    const code = String(((await readJson(req)) as { code?: unknown }).code ?? '').replace(/\D/g, '');
    if (code.length !== 6) throw new HttpError(400, 'wrong_code');
    const t = now();
    const c = await codeRow(env, s.userId);
    if (!c || c.expires_at <= t) throw new HttpError(400, 'code_expired');
    // count the guess first, in one statement, so parallel guesses cannot exceed the limit
    const counted = await env.DB.prepare('UPDATE email_codes SET attempts = attempts + 1 WHERE user_id = ? AND attempts < ? AND expires_at > ?').bind(s.userId, CODE_MAX_ATTEMPTS, t).run();
    if (!counted.meta.changes) throw new HttpError(429, 'code_locked');
    if (!c.code_hash || !safeEqual(await codeHash(env, s.userId, c.email, code), c.code_hash)) {
      const left = CODE_MAX_ATTEMPTS - c.attempts - 1;
      throw new HttpError(left > 0 ? 400 : 429, left > 0 ? 'wrong_code' : 'code_locked', String(Math.max(0, left)));
    }
    try {
      // single use: the code row is removed in the same transaction that verifies the address
      await env.DB.batch([
        env.DB.prepare('DELETE FROM email_codes WHERE user_id = ?').bind(s.userId),
        env.DB.prepare('UPDATE users SET email = ?, email_verified_at = ?, pending_since = NULL, registered_at = IFNULL(registered_at, ?) WHERE id = ?').bind(c.email, t, t, s.userId),
        env.DB.prepare('DELETE FROM email_codes WHERE email = ? AND user_id != ?').bind(c.email, s.userId), // other unfinished attempts for this address
      ]);
    } catch {
      throw new HttpError(409, 'email_in_use'); // verified by another account in the meantime
    }
    logSafe('account.email_verified', { userId: s.userId });
    return json(await status(env, { ...s, verified: true }));
  }

  if (p === '/api/auth/code/resend' && m === 'POST') {
    if (!s?.account) throw new HttpError(401, 'sign_in_required');
    const c = await codeRow(env, s.userId);
    const email = c?.email ?? (await env.DB.prepare('SELECT email FROM users WHERE id = ?').bind(s.userId).first<{ email: string | null }>())?.email;
    if (!email) throw new HttpError(400, 'no_email');
    await issueCode(env, s.userId, email, !(await emailTaken(env, email, s.userId)));
    return json(await status(env, s));
  }

  // Set or change the address. An account that is not verified yet (a new registration, or a username-only
  // account that has just proven ownership by signing in with its credentials) sets it directly; a verified
  // account must give its password again and keeps the old address until the new one is verified.
  if (p === '/api/auth/email' && m === 'POST') {
    if (!s?.account) throw new HttpError(401, 'sign_in_required');
    const b = (await readJson(req)) as { email?: unknown; password?: unknown };
    const email = Email.safeParse(b.email);
    if (!email.success) throw new HttpError(400, 'invalid_email');
    if (s.verified) {
      await throttle(env, `pw:${s.userId}`, 8, 15 * 60_000);
      const u = await env.DB.prepare('SELECT password_hash, email FROM users WHERE id = ?').bind(s.userId).first<{ password_hash: string; email: string }>();
      if (!(await verifyPassword(String(b.password ?? ''), u?.password_hash ?? null))) { await note(env, `pw:${s.userId}`); throw new HttpError(401, 'bad_credentials'); }
      if (u?.email === email.data) throw new HttpError(400, 'same_email');
    }
    await issueCode(env, s.userId, email.data, !(await emailTaken(env, email.data, s.userId)));
    if (!s.verified) await env.DB.prepare('UPDATE users SET email = ? WHERE id = ? AND email_verified_at IS NULL').bind(email.data, s.userId).run();
    return json(await status(env, s));
  }
  if (p === '/api/auth/email/cancel' && m === 'POST') {
    if (!s?.verified) throw new HttpError(401, 'sign_in_required');
    await env.DB.prepare('DELETE FROM email_codes WHERE user_id = ?').bind(s.userId).run();
    return json({ ok: true });
  }

  // ---- password -----------------------------------------------------------------------------------
  if (p === '/api/auth/recover' && m === 'POST') {
    // same answer whether or not the address belongs to an account
    const email = Email.safeParse(((await readJson(req)) as { email?: unknown }).email);
    if (!mailConfigured(env)) throw new HttpError(503, 'mail_unavailable');
    if (email.success) {
      await throttle(env, `r:${email.data}`, 3, HOUR);
      await note(env, `r:${email.data}`);
      const u = await env.DB.prepare('SELECT id FROM users WHERE email = ? AND email_verified_at IS NOT NULL').bind(email.data).first<{ id: string }>();
      if (u) {
        const token = randomToken();
        await env.DB.batch([
          env.DB.prepare(`DELETE FROM email_tokens WHERE user_id = ? AND kind = 'reset'`).bind(u.id),
          env.DB.prepare(`INSERT INTO email_tokens (token_hash, user_id, kind, email, expires_at) VALUES (?, ?, 'reset', ?, ?)`).bind(await sha256(token), u.id, email.data, now() + HOUR),
        ]);
        await sendMail(env, email.data, resetMail(`${env.PUBLIC_BASE_URL}/#/account/reset/${token}`));
      }
    }
    return json({ ok: true });
  }
  if (p === '/api/auth/reset' && m === 'POST') {
    const b = z.object({ token: z.string().min(20).max(100), password: Password }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'weak_password');
    const h = await sha256(b.data.token);
    const tok = await env.DB.prepare(`SELECT user_id, email FROM email_tokens WHERE token_hash = ? AND kind = 'reset' AND used_at IS NULL AND expires_at > ?`).bind(h, now()).first<{ user_id: string; email: string }>();
    if (!tok) throw new HttpError(400, 'invalid_token');
    await env.DB.batch([
      env.DB.prepare('UPDATE email_tokens SET used_at = ? WHERE token_hash = ?').bind(now(), h),
      env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND email = ?').bind(await hashPassword(b.data.password), tok.user_id, tok.email),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(tok.user_id), // every device signs in again
    ]);
    return json({ ok: true });
  }
  if (p === '/api/auth/password' && m === 'POST') {
    if (!s?.verified) throw new HttpError(401, 'sign_in_required');
    const b = z.object({ current: z.string().max(200), next: Password }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'weak_password');
    await throttle(env, `pw:${s.userId}`, 8, 15 * 60_000);
    const u = await env.DB.prepare('SELECT password_hash FROM users WHERE id = ?').bind(s.userId).first<{ password_hash: string }>();
    if (!(await verifyPassword(b.data.current, u?.password_hash ?? null))) { await note(env, `pw:${s.userId}`); throw new HttpError(401, 'bad_credentials'); }
    await env.DB.batch([
      env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(b.data.next), s.userId),
      env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').bind(s.userId, s.tokenHash),
    ]);
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}

/** Scheduled: registrations that never verified their address and own nothing are removed after two days. */
export async function sweepPendingRegistrations(env: Env): Promise<void> {
  const t = now();
  const stale = `SELECT id FROM users WHERE pending_since IS NOT NULL AND pending_since < ${t - 48 * HOUR} AND email_verified_at IS NULL
      AND NOT EXISTS (SELECT 1 FROM videos v WHERE v.user_id = users.id) AND NOT EXISTS (SELECT 1 FROM level_assessments l WHERE l.user_id = users.id) LIMIT 200`;
  await env.DB.batch([
    env.DB.prepare(`DELETE FROM sessions WHERE user_id IN (${stale})`),
    env.DB.prepare(`DELETE FROM email_codes WHERE user_id IN (${stale})`),
    env.DB.prepare(`DELETE FROM users WHERE id IN (${stale})`),
    env.DB.prepare('DELETE FROM login_attempts WHERE at < ?').bind(t - 24 * HOUR),
  ]);
}
