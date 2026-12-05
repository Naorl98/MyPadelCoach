// The one uploader: parts, resuming, retries, cancelling, errors and the session, against a fake file and network.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ApiError } from '../src/core/http/ApiError';
import { HttpClient } from '../src/core/http/HttpClient';
import { UploadService } from '../src/core/upload/UploadService';
import { Cancelled, cancel, canceller, type Canceller, type PartSource, type UploadBody, type UploadPlatform, type UploadResponse } from '../src/core/upload/types';

type Step = UploadResponse | Error | ((c: Canceller) => UploadResponse | Error);
const ok = (body: unknown = { ok: true }): UploadResponse => ({ status: 200, body: JSON.stringify(body) });
const answer = (status: number, body: unknown = {}): UploadResponse => ({ status, body: JSON.stringify(body) });

/** A file of `size` bytes and a network that answers each request with the next scripted step (default 200). */
function rig(size: number, steps: Step[] = [], token: string | null = 'tok1') {
  const sent: { url: string; body: string; headers: Record<string, string> }[] = [];
  const made: string[] = [], discarded: string[] = [];
  let closed = 0;
  const describe = (b: UploadBody) => (b.kind === 'file' ? b.uri : 'blob');
  const platform: UploadPlatform = {
    transport: {
      async put(url, body, headers, onProgress, c) {
        sent.push({ url, body: describe(body), headers });
        const step = steps.shift() ?? ok();
        const r = typeof step === 'function' ? step(c) : step;
        if (r instanceof Error) throw r;
        const len = body.kind === 'file' && body.uri.startsWith('range:') ? Number(body.uri.split(':')[2]) : size;
        onProgress(len, len);
        return r;
      },
    },
    async open(file): Promise<PartSource> {
      assert.equal(file.uri, 'file:///clip.mp4');
      return {
        async whole() { return { kind: 'file', uri: 'whole', temporary: false }; },
        async range(start, length) { const uri = `range:${start}:${length}`; made.push(uri); return { kind: 'file', uri, temporary: true }; },
        discard(b) { if (b.kind === 'file' && b.temporary) discarded.push(b.uri); },
        close() { closed++; },
      };
    },
  };
  const store = { v: token, async get() { return this.v; }, async set(t: string | null) { this.v = t; } };
  const http = new HttpClient({ base: 'https://x.test', store, mode: 'header', fetch: (async () => { throw new Error('no fetch here'); }) as typeof fetch });
  const delays: number[] = [];
  const service = new UploadService(http, platform, undefined, async (ms) => { delays.push(ms); });
  return { service, http, store, sent, made, discarded, delays, closed: () => closed, file: { uri: 'file:///clip.mp4', size } };
}

test('a file is sent as parts 1..n of the right sizes, with the session, and every temporary copy is removed', async () => {
  const r = rig(40);
  const progress: number[] = [];
  await r.service.putParts('/api/videos/v1', r.file, 16, { onSent: (b) => progress.push(b) });
  assert.deepEqual(r.sent.map((s) => `${s.url} ${s.body}`), [
    'https://x.test/api/videos/v1/parts/1 range:0:16',
    'https://x.test/api/videos/v1/parts/2 range:16:16',
    'https://x.test/api/videos/v1/parts/3 range:32:8',
  ]);
  assert.deepEqual(r.sent[0].headers, { Cookie: 'mpc_session=tok1', 'content-type': 'application/octet-stream' });
  assert.deepEqual(r.discarded, r.made);
  assert.equal(r.closed(), 1);
  assert.equal(progress[0], 0);
  assert.equal(progress.at(-1), 40);
  assert.deepEqual(progress, [...progress].sort((a, b) => a - b), 'progress never goes back');
});

test('a file that fits in one part is sent as it is, without a copy', async () => {
  const r = rig(10);
  await r.service.putParts('/api/posts/p1', r.file, 16);
  assert.deepEqual(r.sent.map((s) => `${s.url} ${s.body}`), ['https://x.test/api/posts/p1/parts/1 whole']);
  assert.deepEqual(r.made, []);
});

test('resuming skips the parts the server already has, and counts them as sent', async () => {
  const r = rig(40);
  const progress: number[] = [];
  await r.service.putParts('/api/videos/v1', r.file, 16, { done: new Set([1, 2]), onSent: (b) => progress.push(b) });
  assert.deepEqual(r.sent.map((s) => s.body), ['range:32:8']);
  assert.equal(progress[0], 32);
  assert.equal(progress.at(-1), 40);
});

test('no connection, 429 and server errors are retried after 1, 2, 4, 8 s; the part is read again each time', async () => {
  const r = rig(40, [ok(), new ApiError(0, 'network'), answer(503), answer(429), ok(), ok()]);
  await r.service.putParts('/api/videos/v1', r.file, 16);
  assert.deepEqual(r.sent.map((s) => s.body), ['range:0:16', 'range:16:16', 'range:16:16', 'range:16:16', 'range:16:16', 'range:32:8']);
  assert.deepEqual(r.delays, [1000, 2000, 4000]);
  assert.deepEqual(r.discarded, r.made);
});

test('after five failed attempts the upload gives up with the last error', async () => {
  const r = rig(10, [answer(500), answer(500), answer(500), answer(500), answer(502, { error: 'bad_gateway' })]);
  await assert.rejects(r.service.putParts('/x', r.file, 16), (e: unknown) => e instanceof ApiError && e.status === 502 && e.code === 'bad_gateway');
  assert.equal(r.sent.length, 5);
  assert.deepEqual(r.delays, [1000, 2000, 4000, 8000]);
});

test('a refusal is not retried, and carries the server\'s error code', async () => {
  const r = rig(40, [answer(413, { error: 'file_too_large', message: 'max 8 GB' })]);
  await assert.rejects(r.service.putParts('/x', r.file, 16), (e: unknown) => e instanceof ApiError && e.status === 413 && e.code === 'file_too_large' && e.message === 'max 8 GB');
  assert.equal(r.sent.length, 1);
  assert.deepEqual(r.delays, []);
  assert.equal(r.closed(), 1);
});

test('an answer without a JSON error code is part_failed', async () => {
  const r = rig(10, [{ status: 400, body: 'Bad Request' }]);
  await assert.rejects(r.service.putParts('/x', r.file, 16), (e: unknown) => e instanceof ApiError && e.code === 'part_failed');
});

test('a file that cannot be read is not retried', async () => {
  const r = rig(40);
  const platform = (r.service as unknown as { platform: UploadPlatform }).platform;
  const open = platform.open;
  platform.open = async (f) => ({ ...(await open(f)), range: async () => { throw new ApiError(0, 'unreadable'); } });
  await assert.rejects(r.service.putParts('/x', r.file, 16), (e: unknown) => e instanceof ApiError && e.code === 'unreadable');
  assert.equal(r.sent.length, 0);
});

test('cancelling stops the upload: in flight, between parts, and before it starts', async () => {
  const c = canceller();
  const r = rig(40, [ok(), (cc) => { cancel(cc); return new Cancelled(); }]);
  await assert.rejects(r.service.putParts('/x', r.file, 16, { cancel: c }), Cancelled);
  assert.equal(r.sent.length, 2);
  assert.deepEqual(r.delays, [], 'a cancelled part is not retried');
  assert.deepEqual(r.discarded, r.made);

  const early = canceller();
  cancel(early);
  const r2 = rig(40);
  await assert.rejects(r2.service.putParts('/x', r2.file, 16, { cancel: early }), Cancelled);
  assert.equal(r2.sent.length, 0);
});

test('a refused session ends the session it was sent with', async () => {
  const r = rig(10, [answer(401, { error: 'sign_in_required' })]);
  let told = 0;
  r.http.onSignedOut(() => told++);
  await assert.rejects(r.service.putParts('/x', r.file, 16), (e: unknown) => e instanceof ApiError && e.status === 401);
  assert.equal(told, 1);
  assert.equal(r.store.v, null);
});

test('putFile sends the file whole once, returns the JSON answer, and reports progress', async () => {
  const r = rig(10, [ok({ avatarRev: 7 })]);
  const seen: [number, number][] = [];
  const res = await r.service.putFile<{ avatarRev: number }>('/api/profile/avatar', r.file, 'image/jpeg', { onProgress: (s, t) => seen.push([s, t]) });
  assert.deepEqual(res, { avatarRev: 7 });
  assert.deepEqual(r.sent.map((s) => [s.body, s.headers['content-type']]), [['whole', 'image/jpeg']]);
  assert.deepEqual(seen, [[10, 10]]);
});

test('putFile does not retry, and a failure without a code is "error"', async () => {
  const r = rig(10, [answer(503, 'down')]);
  await assert.rejects(r.service.putFile('/api/profile/avatar', r.file, 'image/jpeg'), (e: unknown) => e instanceof ApiError && e.status === 503 && e.code === 'error');
  assert.equal(r.sent.length, 1);
});
