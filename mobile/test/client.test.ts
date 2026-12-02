// The session layer of the native app, run in Node against a fake server. test/live.test.ts runs the same
// client against the real Worker.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createClient, sessionFromSetCookie, type TokenStore } from '../src/lib/client';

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
