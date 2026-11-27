export class HttpError extends Error {
  constructor(public status: number, public code: string, message?: string) {
    super(message ?? code);
  }
}

export function json(data: unknown, status = 200, headers: HeadersInit = {}): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers },
  });
}

export function errorResponse(e: unknown): Response {
  if (e instanceof HttpError) return json({ error: e.code, message: e.message }, e.status);
  console.error('unhandled', e instanceof Error ? e.stack ?? e.message : String(e));
  return json({ error: 'internal_error' }, 500);
}

export const now = () => Date.now();

export function newId(prefix = ''): string {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return prefix + [...b].map((x) => x.toString(36).padStart(2, '0')).join('').slice(0, 20);
}

export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

export function b64url(buf: ArrayBuffer | Uint8Array): string {
  const u = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let s = '';
  for (const c of u) s += String.fromCharCode(c);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function sha256(s: string): Promise<string> {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
}

async function hmacKey(secret: string) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

export async function hmacHex(secret: string, msg: string): Promise<string> {
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Constant-time string comparison. */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** Signed body for Worker <-> media service calls: header `t=<unix s>,v1=<hex hmac(secret, t + "." + body)>`. */
export async function signBody(secret: string, body: string, ts = Math.floor(Date.now() / 1000)): Promise<string> {
  return `t=${ts},v1=${await hmacHex(secret, `${ts}.${body}`)}`;
}

export async function verifyBody(secret: string, header: string | null, body: string, toleranceS = 300): Promise<boolean> {
  if (!header) return false;
  const m = /^t=(\d+),v1=([0-9a-f]{64})$/.exec(header);
  if (!m) return false;
  const ts = Number(m[1]);
  if (Math.abs(Date.now() / 1000 - ts) > toleranceS) return false;
  return safeEqual(m[2], await hmacHex(secret, `${ts}.${body}`));
}

/** Scoped, expiring URL signature: binds method + path + expiry. */
export async function signPath(secret: string, method: string, path: string, ttlS: number): Promise<string> {
  const exp = Math.floor(Date.now() / 1000) + ttlS;
  const sig = await hmacHex(secret, `${method}\n${path}\n${exp}`);
  return `${path}${path.includes('?') ? '&' : '?'}exp=${exp}&sig=${sig}`;
}

export async function verifyPath(secret: string, method: string, url: URL): Promise<boolean> {
  const exp = Number(url.searchParams.get('exp'));
  const sig = url.searchParams.get('sig') ?? '';
  if (!exp || exp < Date.now() / 1000) return false;
  return safeEqual(sig, await hmacHex(secret, `${method}\n${url.pathname}\n${exp}`));
}

export async function readJson<T>(req: Request, maxBytes = 256 * 1024): Promise<T> {
  const len = Number(req.headers.get('content-length') ?? 0);
  if (len > maxBytes) throw new HttpError(413, 'body_too_large');
  try {
    return (await req.json()) as T;
  } catch {
    throw new HttpError(400, 'invalid_json');
  }
}

/** Log helper that never prints URLs with signatures or tokens. */
export function logSafe(event: string, fields: Record<string, unknown> = {}) {
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (typeof v === 'string' && /sig=|token|secret|authorization/i.test(v)) clean[k] = '[redacted]';
    else clean[k] = v;
  }
  console.log(JSON.stringify({ event, ...clean }));
}
