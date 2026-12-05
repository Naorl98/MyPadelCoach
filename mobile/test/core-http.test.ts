// The session layer of the native app, run in Node against a fake server.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HttpClient, type HttpClientOptions } from '../src/core/http/HttpClient';
import { sessionFromSetCookie } from '../src/core/session/cookie';
import type { TokenStore } from '../src/core/session/TokenStore';
import { AuthApi } from '../src/features/auth/AuthApi';
import { ChatApi } from '../src/features/chat/ChatApi';
import { CoachApi } from '../src/features/coach/CoachApi';

/** The HttpClient with the feature APIs these tests call on top, wired as in src/features/<name>/index.ts. */
const createClient = (o: HttpClientOptions) => {
  const http = new HttpClient(o);
  return Object.assign(http, { api: { ...new AuthApi(http), ...new ChatApi(http), ...new CoachApi(http) } });
};

export const mem = (v: string | null = null): TokenStore & { v: string | null } => ({ v, async get() { return this.v; }, async set(t) { this.v = t; } });

test('reads the session from a Set-Cookie header, also among other cookies', () => {
  assert.equal(sessionFromSetCookie('mpc_session=abc-_1; Path=/; HttpOnly; SameSite=Lax; Max-Age=31536000; Secure'), 'abc-_1');
  assert.equal(sessionFromSetCookie('other=1; Path=/, mpc_session=a%2Bb; Path=/'), 'a+b');
  assert.equal(sessionFromSetCookie('mpc_session=; Path=/; Max-Age=0'), '');
  assert.equal(sessionFromSetCookie('xmpc_session=nope'), undefined);
  assert.equal(sessionFromSetCookie(null), undefined);
});

function fakeServer() {
  const seen: { url: string; cookie: string | null; method: string }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input), h = new Headers(init?.headers);
    seen.push({ url, cookie: h.get('cookie'), method: init?.method ?? 'GET' });
    const json = (b: unknown, status = 200, extra: Record<string, string> = {}) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', ...extra } });
    if (url.endsWith('/api/auth/login')) return json({ state: 'verified' }, 200, { 'set-cookie': 'mpc_session=tok1; Path=/; HttpOnly' });
    if (url.endsWith('/api/auth/logout')) return json({ ok: true }, 200, { 'set-cookie': 'mpc_session=; Path=/; Max-Age=0' });
    if (h.get('cookie') !== 'mpc_session=tok1') return json({ error: 'sign_in_required' }, 401);
    return json({ state: 'verified', id: 'u_1' });
  }) as typeof fetch;
  return { f, seen };
}

test('sign-in stores the session, later requests send it, a cold start restores it, sign-out clears it', async () => {
  const { f, seen } = fakeServer();
  const store = mem();
  const c = createClient({ base: 'https://x.test', store, mode: 'header', fetch: f });
  await c.api.login({ email: 'a@b.c', password: 'p', claim: false });
  assert.equal(store.v, 'tok1');
  await c.api.who();
  assert.equal(seen.at(-1)!.cookie, 'mpc_session=tok1');
  assert.deepEqual(c.authHeaders(), { Cookie: 'mpc_session=tok1' });

  const cold = createClient({ base: 'https://x.test', store, mode: 'header', fetch: f }); // a new process, same secure storage
  assert.equal(await cold.hasToken(), true);
  await cold.api.who();
  assert.equal(seen.at(-1)!.cookie, 'mpc_session=tok1');

  await cold.api.logout();
  assert.equal(store.v, null);
  assert.deepEqual(cold.authHeaders(), {});
});

test('a session the server no longer accepts is forgotten and announced', async () => {
  const { f } = fakeServer();
  const store = mem('stale');
  const c = createClient({ base: 'https://x.test', store, mode: 'header', fetch: f });
  let told = 0;
  c.onSignedOut(() => told++);
  await assert.rejects(c.api.listVideos(), (e: any) => e.status === 401);
  assert.equal(store.v, null);
  assert.equal(told, 1);
});

test('the browser preview never puts the session in a header', async () => {
  const { f, seen } = fakeServer();
  const c = createClient({ base: '', store: mem('tok1'), mode: 'browser', fetch: f });
  await c.api.who().catch(() => undefined);
  assert.equal(seen.at(-1)!.cookie, null);
  assert.deepEqual(c.authHeaders(), {});
});

// ---- the sign-in that bounced back on the iPhone ----
// What React Native does on iOS (RCTNetworking buildRequest): with credentials it first writes the cookies of
// the system jar into the request, then ADDS the headers the app supplied, so two Cookie values are joined with
// a comma. The server below reads the header the way the Worker does (split on ";").
function iosServer() {
  const jar = new Map<string, string>();
  const sessions = new Set<string>();
  const seen: { path: string; cookie: string | null; status: number }[] = [];
  let n = 0;
  const hold: { path: string; release: () => void }[] = [];
  const f = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = new URL(String(input)).pathname, supplied = new Headers(init?.headers).get('cookie');
    const withJar = init?.credentials === 'include';
    const fromJar = withJar && jar.size ? [...jar].map(([k, v]) => `${k}=${v}`).join('; ') : null;
    const cookie = fromJar && supplied ? `${fromJar},${supplied}` : fromJar ?? supplied;
    let session: string | null = null;
    for (const part of (cookie ?? '').split(';')) { const [k, ...v] = part.trim().split('='); if (k === 'mpc_session') { session = v.join('='); break; } }
    const known = !!session && sessions.has(session);
    if (path.startsWith('/slow')) await new Promise<void>((release) => hold.push({ path, release }));
    const answer = (b: unknown, status = 200, setCookie?: string) => {
      seen.push({ path, cookie, status });
      if (setCookie !== undefined && withJar) { if (setCookie) jar.set('mpc_session', setCookie); else jar.delete('mpc_session'); }
      return new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json', ...(setCookie !== undefined ? { 'set-cookie': `mpc_session=${setCookie}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${setCookie ? 31536000 : 0}; Secure` } : {}) } });
    };
    if (path === '/api/auth/login') { if (known) sessions.delete(session!); const t = `tok${++n}`; sessions.add(t); return answer({ state: 'verified' }, 200, t); }
    if (path === '/api/auth/logout') { if (known) sessions.delete(session!); return known ? answer({ ok: true }, 200, '') : answer({ ok: true }); }
    if (path === '/api/me') return answer(known ? { state: 'verified' } : { state: 'none' });
    if (path === '/boom') return answer({ error: 'internal' }, 500);
    return known ? answer({ videos: [], unread: 0, requests: 0 }) : answer({ error: 'sign_in_required' }, 401);
  }) as typeof fetch;
  return { f, seen, sessions, jar, hold };
}
const login = { email: 'a@b.c', password: 'p', claim: false };

test('iOS: the first protected request after signing in is accepted (it was 401 while the system jar also sent the cookie)', async () => {
  const { f, seen, jar } = iosServer();
  const store = mem();
  const c = createClient({ base: 'https://x.test', store, mode: 'header', fetch: f });
  let told = 0;
  c.onSignedOut(() => told++);
  await c.api.login(login);
  await c.api.unread();
  await c.api.listVideos();
  assert.deepEqual(seen.map((r) => r.status), [200, 200, 200]);
  assert.equal(seen[1].cookie, 'mpc_session=tok1'); // one cookie, not "a,mpc_session=a"
  assert.equal(jar.size, 0); // the system jar is left out
  assert.equal(told, 0);
  assert.equal(store.v, 'tok1');
});

test('a late 401 for a request sent before signing in does not sign the new session out', async () => {
  const { f, hold } = iosServer();
  const store = mem();
  const c = createClient({ base: 'https://x.test', store, mode: 'header', fetch: f });
  let told = 0;
  c.onSignedOut(() => told++);
  const early = c.request('GET', '/slow/videos').catch((e: any) => e.status); // sent with no session
  while (!hold.length) await new Promise((r) => setTimeout(r, 1));
  await c.api.login(login);
  hold[0].release();
  assert.equal(await early, 401);
  assert.equal(store.v, 'tok1');
  assert.equal(told, 0);
  await c.api.listVideos(); // still signed in
});

test('a server fault or no network leaves the session alone; a revoked session and sign-out end it', async () => {
  const { f, sessions } = iosServer();
  const store = mem();
  const c = createClient({ base: 'https://x.test', store, mode: 'header', fetch: f });
  let told = 0;
  c.onSignedOut(() => told++);
  await c.api.login(login);
  await assert.rejects(c.request('GET', '/boom'), (e: any) => e.status === 500);
  const down = createClient({ base: 'https://x.test', store, mode: 'header', fetch: (async () => { throw new TypeError('Network request failed'); }) as typeof fetch });
  await assert.rejects(down.api.who(), (e: any) => e.status === 0);
  assert.equal(store.v, 'tok1');
  assert.equal(told, 0);

  sessions.clear(); // revoked on the server (password change, "sign out everywhere", expiry)
  await assert.rejects(c.api.listVideos(), (e: any) => e.status === 401 && e.code === 'sign_in_required');
  assert.equal(store.v, null);
  assert.equal(told, 1);

  await c.api.login(login);
  await c.api.logout();
  assert.equal(store.v, null);
  assert.deepEqual(c.authHeaders(), {});
});

test('uploads and downloads get the session headers, and a refusal ends only the session they were sent with', async () => {
  const { f } = iosServer();
  const store = mem();
  const c = createClient({ base: 'https://x.test', store, mode: 'header', fetch: f });
  let told = 0;
  c.onSignedOut(() => told++);
  assert.deepEqual(await c.authorize(), { headers: {}, token: null });
  await c.api.login(login);
  const auth = await c.authorize();
  assert.deepEqual(auth, { headers: { Cookie: 'mpc_session=tok1' }, token: 'tok1' });
  await c.rejected('tok0'); // refused with an older session
  assert.equal(store.v, 'tok1');
  assert.equal(told, 0);
  await c.rejected(auth.token);
  assert.equal(store.v, null);
  assert.equal(told, 1);
});
