// Integration tests: the real Worker (workerd, local D1 / R2 / Queues) talking to an in-process fake
// media service that speaks the same signed protocol as media-service/server.py.
// The fixture is synthetic tracking data — no real footage is used or committed.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, IncomingMessage, Server } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { unstable_dev, Unstable_DevWorker } from 'wrangler';
import { LANDMARKS } from '../src/shared/court';
import type { AnalysisInput } from '../src/shared/coach/types';
import { makeArtifacts, makeInput } from './fixture';

const SERVICE_SECRET = 'test-service-secret';
const WORKER_PORT = Number(process.env.TEST_WORKER_PORT ?? 48791), SERVICE_PORT = Number(process.env.TEST_SERVICE_PORT ?? 48792);
const BASE = `http://127.0.0.1:${WORKER_PORT}`;
const PART = 16 * 1024 * 1024;

interface JobSpec { job_id: string; lease: string; video_id: string; kind: string; source_url: string; upload_url: string; callback_url: string }
let worker: Unstable_DevWorker;
let service: Server;
let persist: string;
const svc = { mode: 'auto' as 'auto' | 'hold', jobs: [] as JobSpec[], badSignatures: 0, sourceHashes: new Map<string, string>(), scenarios: ['staggered', 'together', 'staggered'] as const, input: null as (() => AnalysisInput) | null };

const sign = (body: string, ts = Math.floor(Date.now() / 1000)) => `t=${ts},v1=${createHmac('sha256', SERVICE_SECRET).update(`${ts}.${body}`).digest('hex')}`;
const readBody = (req: IncomingMessage) => new Promise<string>((res) => { let b = ''; req.on('data', (c) => (b += c)); req.on('end', () => res(b)); });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function callback(spec: JobSpec, action: 'progress' | 'complete' | 'fail', payload: object, signature?: string) {
  const body = JSON.stringify({ lease: spec.lease, ...payload });
  return fetch(`${spec.callback_url}/${action}`, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-mpc-signature': signature ?? sign(body) } });
}
async function putArtifact(spec: JobSpec, rel: string, content: string) {
  const [base, query] = spec.upload_url.split('?');
  return fetch(`${base}${rel}?${query}`, { method: 'PUT', body: content });
}
/** What the real service does: download the source, upload artifacts, report progress, complete. */
async function deliver(spec: JobSpec) {
  const src = await fetch(spec.source_url);
  assert.equal(src.status, 200, 'service can download the source with its signed URL');
  svc.sourceHashes.set(spec.video_id, createHash('sha256').update(Buffer.from(await src.arrayBuffer())).digest('hex'));
  assert.equal((await callback(spec, 'progress', { stage: 'track', progress: 0.5 })).status, 200);
  for (const [rel, content] of Object.entries(makeArtifacts(svc.input?.() ?? makeInput([...svc.scenarios])))) assert.equal((await putArtifact(spec, rel, content)).status, 200, rel);
  return callback(spec, 'complete', { result: { timings: {} } });
}

class Client {
  cookie = '';
  async req(method: string, path: string, body?: unknown, raw?: Buffer) {
    const res = await fetch(BASE + path, {
      method,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
      body: (raw as unknown as BodyInit) ?? (body !== undefined ? JSON.stringify(body) : undefined),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    return { status: res.status, data: (await res.json().catch(() => ({}))) as any };
  }
  async ok(method: string, path: string, body?: unknown, raw?: Buffer) {
    const r = await this.req(method, path, body, raw);
    assert.ok(r.status >= 200 && r.status < 300, `${method} ${path} -> ${r.status} ${JSON.stringify(r.data)}`);
    return r.data;
  }
  static async create() { const c = new Client(); await c.ok('GET', '/api/session'); return c; }
  detail(id: string) { return this.ok('GET', `/api/videos/${id}`); }
  async upload(mode = 'points', bytes?: Buffer) {
    const buf = bytes ?? randomBytes(4096);
    const v = await this.ok('POST', '/api/videos', { filename: 'synthetic.mp4', size: buf.length, contentType: 'video/mp4', mode, focus: [], level: 'beginner' });
    for (let n = 1; n <= v.parts; n++) await this.ok('PUT', `/api/videos/${v.videoId}/parts/${n}`, undefined, buf.subarray((n - 1) * PART, n * PART));
    const done = await this.ok('POST', `/api/videos/${v.videoId}/complete`);
    return { id: v.videoId as string, jobId: done.jobId as string, sha: createHash('sha256').update(buf).digest('hex') };
  }
  async waitFor(id: string, pred: (d: any) => boolean, what: string, timeoutMs = 40_000) {
    const t0 = Date.now();
    let d: any;
    while (Date.now() - t0 < timeoutMs) {
      d = await this.detail(id);
      if (pred(d)) return d;
      await sleep(300);
    }
    throw new Error(`timeout waiting for ${what}; last: ${JSON.stringify({ status: d?.video.status, job: d?.job, points: d?.points, report: d?.report && { rev: d.report.rev, current: d.report.current } })}`);
  }
  async toReport(mode = 'points') {
    const up = await this.upload(mode);
    await this.waitFor(up.id, (d) => d.video.status === 'needs_identity', 'needs_identity');
    await this.ok('POST', `/api/videos/${up.id}/identity`, { me: [1], partner: [2], opp1: [3], opp2: [4] });
    await this.waitFor(up.id, (x) => x.video.status === 'ready' && x.report?.current, 'first report (awaiting confirmation)');
    const d = await this.confirmPoints(up.id);
    return { ...up, d };
  }
  /** What the user does in the point editor: accept the proposed boundaries as real play. */
  async confirmPoints(id: string) {
    const before = await this.detail(id);
    const res = await this.ok('PUT', `/api/videos/${id}/points`, { points: before.points.map((p: any) => ({ id: p.id, start: p.start_s, end: p.end_s, confirmed: true })) });
    const d = await this.waitFor(id, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev > (before.report?.rev ?? -1), 'report after confirmation');
    return Object.assign(d, { confirmChanged: res.changed as string[] });
  }
}
const waitJob = async (pred: (j: JobSpec) => boolean) => {
  for (let i = 0; i < 130; i++) { const j = svc.jobs.find(pred); if (j) return j; await sleep(300); }
  throw new Error('job was never dispatched to the media service');
};

before(async () => {
  persist = mkdtempSync(join(tmpdir(), 'mpc-test-'));
  execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'migrations', 'apply', 'my-padel-coach', '--local', '--persist-to', persist], { stdio: 'pipe' });
  service = createServer(async (req, res) => {
    const body = await readBody(req);
    const m = /^t=(\d+),v1=([0-9a-f]+)$/.exec(String(req.headers['x-mpc-signature'] ?? ''));
    if (!m || sign(body, Number(m[1])) !== req.headers['x-mpc-signature']) { svc.badSignatures++; res.writeHead(401).end(); return; }
    if (req.method === 'POST' && req.url === '/v1/jobs') {
      const spec = JSON.parse(body) as JobSpec;
      svc.jobs.push(spec);
      res.writeHead(202, { 'content-type': 'application/json' }).end('{"accepted":true}');
      if (svc.mode === 'auto') deliver(spec).catch((e) => console.error('fake service', e));
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  }).listen(SERVICE_PORT, '127.0.0.1');
  worker = await unstable_dev('src/worker/index.ts', {
    config: 'wrangler.jsonc', ip: '127.0.0.1', port: WORKER_PORT, persistTo: persist, envFiles: ['test/test.vars'], logLevel: 'error',
    vars: { PUBLIC_BASE_URL: BASE, MEDIA_SERVICE_URL: `http://127.0.0.1:${SERVICE_PORT}`, ENVIRONMENT: 'local' },
    experimental: { disableExperimentalWarning: true },
  });
});
after(async () => {
  await worker?.stop();
  service?.close();
  try { rmSync(persist, { recursive: true, force: true }); } catch { /* files may still be locked on Windows */ }
});

test('upload to report: resumable multipart, processing, identity, report, signed playback', async () => {
  svc.mode = 'auto';
  const c = await Client.create();
  const buf = randomBytes(PART + 70_000); // two parts
  const v = await c.ok('POST', '/api/videos', { filename: 'synthetic.mp4', size: buf.length, contentType: 'video/mp4', mode: 'points', focus: ['positioning'], level: 'beginner' });
  assert.equal(v.parts, 2);
  assert.equal((await c.req('PUT', `/api/videos/${v.videoId}/parts/2`, undefined, buf.subarray(0, 10))).status, 400, 'wrong part size is rejected');
  await c.ok('PUT', `/api/videos/${v.videoId}/parts/1`, undefined, buf.subarray(0, PART));
  assert.equal((await c.req('POST', `/api/videos/${v.videoId}/complete`)).status, 409, 'cannot complete with a part missing');
  // "connection dropped": the client asks what is already stored and sends only the rest
  assert.deepEqual((await c.ok('GET', `/api/videos/${v.videoId}/upload`)).uploadedParts, [1]);
  await c.ok('PUT', `/api/videos/${v.videoId}/parts/2`, undefined, buf.subarray(PART));
  await c.ok('POST', `/api/videos/${v.videoId}/complete`);

  const ni = await c.waitFor(v.videoId, (d) => d.video.status === 'needs_identity', 'needs_identity');
  assert.equal(svc.sourceHashes.get(v.videoId), createHash('sha256').update(buf).digest('hex'), 'the service received exactly the uploaded bytes');
  assert.equal(ni.points.length, 3, 'point proposals are stored');
  assert.equal(ni.report, null, 'no report before the player is identified');
  const sel = await c.ok('GET', `/api/videos/${v.videoId}/selection`);
  assert.equal(sel.tracks.length, 4);
  assert.equal((await c.req('POST', `/api/videos/${v.videoId}/identity`, { me: [1], partner: [99] })).status, 400, 'unknown track rejected');
  assert.equal((await c.req('POST', `/api/videos/${v.videoId}/identity`, { me: [1], partner: [1] })).status, 400, 'same track twice rejected');
  await c.ok('POST', `/api/videos/${v.videoId}/identity`, { me: [1], partner: [2], opp1: [3], opp2: [4] });

  // audio-proposed intervals are only candidates: the first report coaches nothing and asks for confirmation
  const d0 = await c.waitFor(v.videoId, (x) => x.video.status === 'ready' && x.report?.current, 'report');
  assert.equal(d0.report.data.needsConfirmation, true);
  assert.equal(d0.report.data.findings.length + d0.report.data.patterns.length + d0.report.data.priorities.length, 0, 'no tactical feedback before play is confirmed');
  assert.ok(d0.points.every((p: any) => p.source === 'auto' && p.status === 'unconfirmed'));
  assert.equal(d0.report.data.coverage.points.unconfirmed, 3);

  // the user confirms the boundaries in the point editor -> every point is analysed and the report is recomputed
  const d = await c.confirmPoints(v.videoId);
  assert.equal(d.confirmChanged.length, 3, 'confirming re-analyses every confirmed point');
  assert.ok(d.points.every((p: any) => p.source === 'user' && p.status !== 'unconfirmed'));
  const r = d.report.data;
  assert.equal(r.needsConfirmation, false);
  assert.equal(r.coverage.points.unconfirmed, 0);
  assert.ok(r.findings.some((f: any) => f.type === 'staggered_advance'));
  for (const f of r.findings) assert.ok(f.evidence.end > f.evidence.start && f.evidence.end <= d.video.duration && f.videoId === v.videoId);
  const st = r.patterns.find((p: any) => p.type === 'staggered_advance');
  assert.equal(st.occurrences, 2);
  assert.equal(st.eligible, 3);
  assert.equal(r.coverage.points.analyzed + r.coverage.points.partial + r.coverage.points.skipped + r.coverage.points.failed + r.coverage.points.unconfirmed, 3);

  // playback: scoped + expiring URL, Range support, nothing without a valid signature
  const { urls } = await c.ok('GET', `/api/videos/${v.videoId}/media-urls?names=playback.mp4`);
  const part = await fetch(BASE + urls['playback.mp4'], { headers: { range: 'bytes=0-9' } });
  assert.equal(part.status, 206);
  assert.match(part.headers.get('content-range') ?? '', /^bytes 0-9\/\d+$/);
  assert.equal((await part.arrayBuffer()).byteLength, 10);
  assert.equal((await fetch(`${BASE}/media/${v.videoId}/playback.mp4`)).status, 403);
  assert.equal((await fetch(BASE + urls['playback.mp4'].replace(/sig=.{6}/, 'sig=000000'))).status, 403);
  assert.equal((await fetch(BASE + urls['playback.mp4'].replace('playback.mp4', 'input.json'))).status, 403, 'a signature is bound to one path');
  assert.equal((await fetch(BASE + urls['playback.mp4'].replace(/exp=\d+/, 'exp=1'))).status, 403, 'expired');
});

test('permissions: other users, anonymous requests and unsigned service calls get nothing', async () => {
  svc.mode = 'auto';
  const owner = await Client.create();
  const { id } = await owner.toReport();
  const other = await Client.create();
  for (const [m, p, b] of [
    ['GET', `/api/videos/${id}`], ['GET', `/api/videos/${id}/selection`], ['GET', `/api/videos/${id}/media-urls`], ['GET', `/api/videos/${id}/upload`],
    ['POST', `/api/videos/${id}/identity`, { me: [2] }], ['PUT', `/api/videos/${id}/points`, { points: [{ start: 0, end: 5 }] }],
    ['POST', `/api/videos/${id}/retry`], ['POST', `/api/videos/${id}/cancel`], ['DELETE', `/api/videos/${id}`],
  ] as [string, string, unknown?][]) assert.equal((await other.req(m, p, b)).status, 404, `${m} ${p} as another user`);
  assert.equal((await other.ok('GET', '/api/videos')).videos.length, 0);
  assert.equal((await owner.ok('GET', '/api/videos')).videos.length, 1);
  assert.equal((await new Client().req('GET', `/api/videos/${id}`)).status, 401, 'no session');
  assert.equal((await new Client().req('GET', '/api/videos')).status, 401);
  const cross = await fetch(`${BASE}/api/videos/${id}`, { method: 'DELETE', headers: { cookie: owner.cookie, origin: 'https://evil.example' } });
  assert.equal(cross.status, 403, 'cross-origin mutation rejected');
  assert.equal((await owner.detail(id)).video.id, id, 'still there');

  const spec = svc.jobs.find((j) => j.video_id === id)!;
  assert.equal((await callback(spec, 'progress', { stage: 'x', progress: 0.1 }, 't=1,v1=' + '0'.repeat(64))).status, 401, 'forged callback');
  assert.equal((await callback(spec, 'progress', {}, sign('{"something":"else"}'))).status, 401, 'signature over a different body');
  assert.equal((await fetch(`${BASE}/internal/media/${id}/source`)).status, 403, 'source needs a signed URL');
  // an upload URL is scoped to its own video/job prefix
  const otherVideo = (await owner.upload()).id;
  const [base, q] = spec.upload_url.split('?');
  assert.equal((await fetch(`${base.replace(id, otherVideo)}input.json?${q}`, { method: 'PUT', body: '{}' })).status, 403);
  assert.equal((await fetch(`${base}../../${otherVideo}/out/input.json?${q}`, { method: 'PUT', body: '{}' })).status >= 400, true);
});

test('duplicates: repeated completes and replayed callbacks do not create extra jobs, points or reports', async () => {
  svc.mode = 'auto';
  const c = await Client.create();
  const { id, jobId, d } = await c.toReport();
  const again = await c.ok('POST', `/api/videos/${id}/complete`);
  assert.equal(again.jobId, jobId, 'second complete returns the same job');
  assert.equal(svc.jobs.filter((j) => j.video_id === id).length, 1, 'dispatched once');
  const spec = svc.jobs.find((j) => j.video_id === id)!;
  assert.equal((await callback(spec, 'complete', { result: {} })).status, 409, 'replayed completion is refused');
  assert.equal((await callback(spec, 'fail', { error: 'late failure', retryable: true })).status, 409, 'a late failure cannot undo success');
  await sleep(1500);
  const after = await c.detail(id);
  assert.equal(after.points.length, d.points.length);
  assert.deepEqual(after.points.map((p: any) => p.id), d.points.map((p: any) => p.id));
  assert.equal(after.video.status, 'ready');
  assert.equal(after.report.rev, d.report.rev);
});

test('corrections: editing a point re-runs only that point; changing identity invalidates everything', async () => {
  svc.mode = 'auto';
  const c = await Client.create();
  const { id, d } = await c.toReport();
  const rev0 = d.report.rev;
  const [p0, p1, p2] = d.points;
  // end point 0 before the front/back gap forms (the solo advance starts at 2 s); keep the others untouched
  const edit = await c.ok('PUT', `/api/videos/${id}/points`, { points: [{ id: p0.id, start: 0.5, end: 3 }, { id: p1.id, start: p1.start_s, end: p1.end_s }, { id: p2.id, start: p2.start_s, end: p2.end_s }] });
  assert.deepEqual(edit.changed, [p0.id], 'only the edited point is re-analyzed');
  const d1 = await c.waitFor(id, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev > rev0, 'report after point edit');
  assert.equal(d1.points.find((p: any) => p.id === p0.id).source, 'user');
  assert.ok(d1.points.every((p: any) => p.rev === d1.video.analysisRev), 'unchanged points are carried to the new revision');
  const stag = (r: any) => r.findings.filter((f: any) => f.type === 'staggered_advance').map((f: any) => f.pointId);
  assert.ok(stag(d.report.data).includes(p0.id));
  assert.ok(!stag(d1.report.data).includes(p0.id), 'the old finding for the edited point is gone');
  for (const f of d1.report.data.findings.filter((x: any) => x.pointId === p0.id)) assert.ok(f.start >= 0.5 - 0.11 && f.end <= 3.11);

  assert.equal((await c.req('PUT', `/api/videos/${id}/points`, { points: [{ start: 0, end: 10 }, { start: 5, end: 12 }] })).status, 400, 'overlap rejected');
  assert.equal((await c.req('PUT', `/api/videos/${id}/points`, { points: [{ start: 0, end: 9999 }] })).status, 400, 'beyond the video rejected');

  // swap me <-> partner: every finding must be recomputed from the new perspective
  await c.ok('POST', `/api/videos/${id}/identity`, { me: [2], partner: [1], opp1: [3], opp2: [4] });
  const mid = await c.detail(id);
  assert.ok(mid.video.analysisRev > d1.video.analysisRev);
  if (mid.report) assert.ok(!mid.report.current || mid.report.rev === mid.video.analysisRev, 'a report from the old identity is never marked current');
  const d2 = await c.waitFor(id, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev === x.video.analysisRev && x.report.rev > d1.report.rev, 'report after identity change');
  assert.deepEqual(d2.video.identity.me, [2]);
  assert.notDeepEqual(d2.report.data.findings.map((f: any) => f.title + f.interpretation), d1.report.data.findings.map((f: any) => f.title + f.interpretation));
  const bounds = (x: any) => x.points.map((p: any) => [p.id, p.start_s, p.end_s, p.source]);
  assert.deepEqual(bounds(d2), bounds(d1), 'confirmed boundaries survive switching the player');

  // the four selections in turn (each player of each pair): always a fresh report for that selection
  let last = d2;
  for (const idn of [{ me: [3], partner: [4], opp1: [1], opp2: [2] }, { me: [4], partner: [3], opp1: [1], opp2: [2] }, { me: [1], partner: [2], opp1: [3], opp2: [4] }]) {
    await c.ok('POST', `/api/videos/${id}/identity`, idn);
    const now = await c.detail(id);
    assert.ok(!now.report?.current || now.report.rev === now.video.analysisRev, 'the report of the previous selection is not current');
    const next = await c.waitFor(id, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev > last.report.rev, 'report after switching player');
    assert.deepEqual(next.video.identity, idn);
    assert.equal(next.report.rev, next.video.analysisRev);
    assert.deepEqual(bounds(next), bounds(d1));
    assert.ok(next.points.every((p: any) => p.rev === next.video.analysisRev && p.status !== 'pending'));
    last = next;
  }

  // rerun one point
  await c.ok('POST', `/api/videos/${id}/points/${p1.id}/rerun`);
  const d3 = await c.waitFor(id, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev > last.report.rev, 'report after rerun');
  assert.equal(d3.points.length, 3);
});

test('cancel and retry: a cancelled or superseded run cannot write anything; the retry gets a new lease', async () => {
  svc.mode = 'hold';
  const c = await Client.create();
  const up = await c.upload();
  const first = await waitJob((j) => j.video_id === up.id);
  assert.equal((await callback(first, 'progress', { stage: 'track', progress: 0.3 })).status, 200);
  assert.equal((await c.detail(up.id)).job.progress, 0.3);
  assert.equal((await c.ok('POST', `/api/videos/${up.id}/cancel`)).cancelled, true);
  assert.equal((await c.detail(up.id)).video.statusDetail, 'cancelled');
  assert.equal((await callback(first, 'progress', { stage: 'track', progress: 0.6 })).status, 409, 'service is told to stop');
  assert.equal((await putArtifact(first, 'input.json', '{}')).status, 409, 'cancelled run cannot store artifacts');
  assert.equal((await callback(first, 'complete', { result: {} })).status, 409);
  assert.equal((await c.detail(up.id)).video.status, 'failed');

  await c.ok('POST', `/api/videos/${up.id}/retry`);
  const second = await waitJob((j) => j.video_id === up.id && j.job_id !== first.job_id);
  assert.notEqual(second.lease, first.lease);
  assert.equal((await callback({ ...second, lease: first.lease }, 'complete', { result: {} })).status, 409, 'old lease on the new job');
  assert.equal((await deliver(second)).status, 200);
  assert.equal((await c.detail(up.id)).video.status, 'needs_identity');
  svc.mode = 'auto';
});

test('retryable failure: the job is re-dispatched with a new lease, bounded by max attempts', async () => {
  svc.mode = 'hold';
  const c = await Client.create();
  const up = await c.upload();
  const a1 = await waitJob((j) => j.video_id === up.id);
  assert.equal((await callback(a1, 'fail', { error: 'worker crashed', retryable: true })).status, 200);
  const a2 = await waitJob((j) => j.video_id === up.id && j.lease !== a1.lease);
  assert.equal(a2.job_id, a1.job_id, 'same job, new attempt');
  assert.equal((await callback(a1, 'complete', { result: {} })).status, 409, 'first attempt is now stale');
  assert.equal((await callback(a2, 'fail', { error: 'unsupported codec', retryable: false })).status, 200);
  const d = await c.detail(up.id);
  assert.equal(d.video.status, 'failed');
  assert.equal(d.job.retryable, false);
  assert.equal(d.video.statusDetail, 'unsupported codec');
  svc.mode = 'auto';
});

test('deletion: data is gone and nothing in flight can bring it back', async () => {
  svc.mode = 'auto';
  const c = await Client.create();
  const { id } = await c.toReport();
  const spec = svc.jobs.find((j) => j.video_id === id)!;
  const { urls } = await c.ok('GET', `/api/videos/${id}/media-urls?names=playback.mp4,summary.json`);
  assert.equal((await fetch(BASE + urls['playback.mp4'])).status, 200);
  await c.ok('DELETE', `/api/videos/${id}`);
  assert.equal((await c.req('GET', `/api/videos/${id}`)).status, 404);
  assert.equal((await c.ok('GET', '/api/videos')).videos.length, 0);
  assert.equal((await fetch(BASE + urls['playback.mp4'])).status, 404, 'still-valid signed URL no longer resolves');
  assert.equal((await fetch(BASE + urls['summary.json'])).status, 404);
  assert.equal((await fetch(spec.source_url)).status, 404, 'source is deleted too');
  // late writes from a run that was still going
  assert.equal((await putArtifact(spec, 'input.json', '{}')).status, 409);
  assert.equal((await callback(spec, 'complete', { result: {} })).status, 409);
  assert.equal((await c.req('POST', `/api/videos/${id}/identity`, { me: [1] })).status, 404);
  await sleep(1500);
  assert.equal((await c.req('GET', `/api/videos/${id}`)).status, 404, 'did not reappear');
  assert.equal((await fetch(BASE + urls['playback.mp4'])).status, 404);

  // deleting while processing: the run is stopped and its output refused
  svc.mode = 'hold';
  const up = await c.upload();
  const running = await waitJob((j) => j.video_id === up.id);
  await c.ok('DELETE', `/api/videos/${up.id}`);
  assert.equal((await callback(running, 'progress', { stage: 'track', progress: 0.5 })).status, 409);
  assert.equal((await putArtifact(running, 'playback.mp4', 'late')).status, 409);
  assert.equal((await c.ok('GET', '/api/videos')).videos.length, 0);
  svc.mode = 'auto';
});

test('manual court calibration: marking the court turns an unmeasured video into a measured report', async () => {
  // the media service could not calibrate this video; the camera is steady for the first 20 s and moves afterwards
  svc.mode = 'auto';
  svc.input = () => {
    const input = makeInput(['staggered', 'together', 'staggered'], { calibrated: false });
    input.camera_segments = [{ start: 0, end: 20, static: true }, { start: 20, end: input.video.duration, static: false }];
    input.calibrations = [{ start: 0, end: 20, calibration: null, error: 'service lines not found' }, { start: 20, end: input.video.duration, calibration: null, error: 'camera moving: no stable view to calibrate' }];
    input.quality = { static_camera_frac: 0.42, calibrated_frac: 0 };
    return input;
  };
  const c = await Client.create();
  const { id, d } = await c.toReport();
  svc.input = null;
  assert.equal(d.report.data.findings.length, 0, 'no positions, so no findings');
  assert.ok(d.points.every((p: any) => p.status === 'skipped'));
  const bounds = (x: any) => x.points.map((p: any) => [p.id, p.start_s, p.end_s, p.source]);

  const state = await c.ok('GET', `/api/videos/${id}/calibration`);
  assert.deepEqual(state.segments.map((s: any) => [s.static, s.source]), [[true, null], [false, null]]);
  assert.deepEqual(state.manual, []);

  // the fixture's picture shows court point (X, Y) at pixel (100 + 70 X, 60 + 22 Y)
  const at = (ids: string[]) => ids.map((lid) => { const l = LANDMARKS.find((x) => x.id === lid)!; return { id: lid, x: 100 + 70 * l.x, y: 60 + 22 * l.y }; });
  const post = (t: number, points: object[]) => c.req('POST', `/api/videos/${id}/calibration`, { t, points });
  const rejected = async (t: number, points: object[], problem: string) => {
    const r = await post(t, points);
    assert.equal(r.status, 422, `${problem}: ${JSON.stringify(r.data)}`);
    assert.equal(r.data.problem, problem);
  };
  const good = at(['fs_l', 'fs_c', 'fs_r', 'net_c', 'ns_l', 'ns_c', 'ns_r']);
  await rejected(4, at(['fs_l', 'fs_r', 'ns_l', 'ns_r']), 'too_few');
  await rejected(4, good.map((p) => ({ ...p, id: p.id.endsWith('_l') ? p.id.replace('_l', '_r') : p.id.endsWith('_r') ? p.id.replace('_r', '_l') : p.id })), 'mirrored');
  await rejected(4, good.map((p) => (p.id === 'ns_r' ? { ...p, x: p.x - 120, y: p.y - 60 } : p)), 'misaligned');
  await rejected(30, good, 'camera_moving'); // one marked frame is never applied where the picture moves
  const untouched = await c.detail(id);
  assert.equal(untouched.video.analysisRev, d.video.analysisRev, 'rejected markings change nothing');
  const other = await Client.create();
  assert.equal((await other.req('POST', `/api/videos/${id}/calibration`, { t: 4, points: good })).status, 404, 'another user cannot calibrate this video');

  const saved = await c.ok('POST', `/api/videos/${id}/calibration`, { t: 4, points: good });
  assert.deepEqual(saved.segments.map((s: any) => s.source), ['manual', null]);
  assert.equal(saved.manual[0].check.holdOut.length, 7);
  const mid = await c.detail(id);
  assert.ok(mid.video.analysisRev > d.video.analysisRev);
  assert.ok(!mid.report?.current || mid.report.rev === mid.video.analysisRev, 'the report made without a calibration is no longer current');
  const d1 = await c.waitFor(id, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev === x.video.analysisRev && x.report.rev > d.report.rev, 'report after court marking');
  assert.deepEqual(d1.video.identity, d.video.identity, 'selected players are kept');
  assert.deepEqual(bounds(d1), bounds(d), 'confirmed boundaries are kept');
  const [p0, p1, p2] = d1.points;
  assert.equal(p0.status, 'analyzed');
  assert.ok(d1.report.data.findings.some((f: any) => f.type === 'staggered_advance' && f.pointId === p0.id), 'the existing tracking is measured with the marked court');
  assert.equal(p2.status, 'skipped', 'the point filmed while the camera moves stays unmeasured');
  assert.ok(d1.report.data.findings.every((f: any) => f.end <= 20.5), 'no finding comes from the moving part');
  assert.ok(d1.report.data.limitations.some((l: string) => l.includes('7')), 'the report says the court was marked manually');
  void p1;
  const sel = await c.ok('GET', `/api/videos/${id}/selection`);
  assert.equal(sel.court.length, 1);
  assert.deepEqual([sel.court[0].start, sel.court[0].end], [0, 20]);
  assert.deepEqual(sel.tracks.map((t: any) => t.side), ['near', 'near', 'far', 'far']);

  // switching the player after marking: still measured, still the same boundaries
  await c.ok('POST', `/api/videos/${id}/identity`, { me: [2], partner: [1], opp1: [3], opp2: [4] });
  const d2 = await c.waitFor(id, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev > d1.report.rev, 'report for the partner');
  assert.equal(d2.points[0].status, 'analyzed');
  assert.deepEqual(bounds(d2), bounds(d));
  assert.equal((await c.ok('GET', `/api/videos/${id}/calibration`)).manual.length, 1, 'the marking survives a player switch');

  // deleting the marking goes back to the honest "not measured" report, under a new revision
  const cleared = await c.ok('DELETE', `/api/videos/${id}/calibration`);
  assert.deepEqual(cleared.manual, []);
  const d3 = await c.waitFor(id, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev > d2.report.rev, 'report after deleting the marking');
  assert.equal(d3.report.data.findings.length, 0);
  assert.ok(d3.points.every((p: any) => p.status === 'skipped'));
});

test('validation: bad uploads are rejected up front', async () => {
  const c = await Client.create();
  const mk = (o: object) => c.req('POST', '/api/videos', { filename: 'a.mp4', size: 1000, contentType: 'video/mp4', mode: 'open', focus: [], level: 'beginner', ...o });
  assert.equal((await mk({ filename: 'notes.pdf', contentType: 'application/pdf' })).status, 415);
  assert.equal((await mk({ size: 9 * 1024 ** 3 })).status, 413);
  assert.equal((await mk({ mode: 'whatever' })).status, 400);
  assert.equal((await mk({ size: 0 })).status, 400);
  assert.equal(svc.badSignatures, 0, 'every request the Worker sent to the service was correctly signed');
});
