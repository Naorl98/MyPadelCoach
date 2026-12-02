import type { Env } from './env';
import { b64url, HttpError, now, randomToken, safeEqual, sha256 } from './lib';

const COOKIE = 'mpc_session';
const MAX_AGE_S = 60 * 60 * 24 * 365;
const ACCOUNT_SESSION_MS = 60 * 24 * 3600 * 1000; // 60 days, extended while in use

export interface Session {
  userId: string;
  /** true: an account session (a row in `sessions`); false: a legacy anonymous device cookie */
  account: boolean;
  /** true: the account has a verified e-mail address. Only such sessions may use the app. */
  verified: boolean;
  tokenHash: string;
}

function readCookie(req: Request, name: string): string | null {
  const h = req.headers.get('cookie');
  if (!h) return null;
  for (const part of h.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}

export function cookieFor(env: Env, token: string | null): string {
  const secure = env.ENVIRONMENT === 'local' ? '' : '; Secure';
  return token === null
    ? `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`
    : `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_S}${secure}`;
}

/**
 * The HttpOnly cookie holds a random 256-bit token; only its hash is stored.
 *  - account sessions: a row in `sessions`, expiring, revocable (sign-out, password change, reset);
 *  - legacy anonymous device users (created before accounts were required): the token of a `users` row
 *    without credentials. Such a cookie opens nothing by itself; it only proves which analyses belong to
 *    this device, so that registering or signing in from it can attach them to the account.
 * Nothing is created here: a visitor without a valid cookie has no session.
 */
export async function getSession(req: Request, env: Env): Promise<Session | null> {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const h = await sha256(token);
  const t = now();
  const s = await env.DB.prepare('SELECT s.user_id, s.last_seen_at, u.email_verified_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?')
    .bind(h, t).first<{ user_id: string; last_seen_at: number; email_verified_at: number | null }>();
  if (s) {
    if (t - s.last_seen_at > 6 * 3600 * 1000) await env.DB.prepare('UPDATE sessions SET last_seen_at = ?, expires_at = ? WHERE token_hash = ?').bind(t, t + ACCOUNT_SESSION_MS, h).run();
    return { userId: s.user_id, account: true, verified: !!s.email_verified_at, tokenHash: h };
  }
  const row = await env.DB.prepare('SELECT id FROM users WHERE token_hash = ? AND password_hash IS NULL').bind(h).first<{ id: string }>();
  return row ? { userId: row.id, account: false, verified: false, tokenHash: h } : null;
}

/** New account session; returns the Set-Cookie value. */
export async function startAccountSession(env: Env, userId: string, req?: Request): Promise<string> {
  const token = randomToken();
  const t = now();
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_seen_at, expires_at, label) VALUES (?, ?, ?, ?, ?, ?)').bind(await sha256(token), userId, t, t, t + ACCOUNT_SESSION_MS, req?.headers.get('user-agent')?.slice(0, 160) ?? null).run();
  return cookieFor(env, token);
}

/** Require that the CSRF-relevant mutation comes from our own origin. */
export function assertSameOrigin(req: Request) {
  if (req.method === 'GET' || req.method === 'HEAD') return;
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) throw new HttpError(403, 'bad_origin');
}

// ---- passwords ---------------------------------------------------------------------------------
// PBKDF2-SHA256 through Web Crypto (native code). The iteration count is stored with every hash so it can
// be raised later; 100 000 is the most the Workers runtime accepts.
export const PBKDF2_ITERATIONS = 100_000;

async function pbkdf2(password: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256));
}
const unb64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${b64url(salt)}$${b64url(await pbkdf2(password, salt, PBKDF2_ITERATIONS))}`;
}

export async function verifyPassword(password: string, stored: string | null): Promise<boolean> {
  const m = /^pbkdf2-sha256\$(\d+)\$([\w-]+)\$([\w-]+)$/.exec(stored ?? '');
  if (!m) return false;
  return safeEqual(b64url(await pbkdf2(password, unb64(m[2]), Number(m[1]))), m[3]);
}
