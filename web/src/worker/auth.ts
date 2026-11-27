import type { Env } from './env';
import { HttpError, newId, now, randomToken, sha256 } from './lib';

const COOKIE = 'mpc_session';
const MAX_AGE_S = 60 * 60 * 24 * 365;

export interface Session {
  userId: string;
  setCookie?: string;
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

/**
 * Device-bound account: a random 256-bit token in an HttpOnly cookie; only its hash is stored.
 * Every video, job and report is scoped to the owning user id.
 */
export async function getSession(req: Request, env: Env, create: boolean): Promise<Session> {
  const token = readCookie(req, COOKIE);
  if (token) {
    const row = await env.DB.prepare('SELECT id FROM users WHERE token_hash = ?').bind(await sha256(token)).first<{ id: string }>();
    if (row) {
      return { userId: row.id };
    }
  }
  if (!create) throw new HttpError(401, 'unauthenticated');
  const newToken = randomToken();
  const id = newId('u_');
  const t = now();
  await env.DB.prepare('INSERT INTO users (id, token_hash, created_at, last_seen_at) VALUES (?, ?, ?, ?)').bind(id, await sha256(newToken), t, t).run();
  const secure = env.ENVIRONMENT === 'local' ? '' : '; Secure';
  return { userId: id, setCookie: `${COOKIE}=${encodeURIComponent(newToken)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${MAX_AGE_S}${secure}` };
}

/** Require that the CSRF-relevant mutation comes from our own origin. */
export function assertSameOrigin(req: Request) {
  if (req.method === 'GET' || req.method === 'HEAD') return;
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) throw new HttpError(403, 'bad_origin');
}
