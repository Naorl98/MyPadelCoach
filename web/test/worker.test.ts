// Integration tests: the real Worker (workerd, local D1 / R2 / Queues) talking to an in-process fake
import { israelToUtc, utcToIsrael } from '../src/shared/time';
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
interface ClipSpec { clip_id: string; token: string; source_url: string; upload_url: string; callback_url: string; start: number; end: number }
interface ReelSpec { reel_id: string; token: string; title: string; brand: string; mute: boolean; sources: { id: string; url: string; analysed: boolean; candidates: unknown[] }[]; segments: { source: string; start: number; end: number }[] | null; upload_url: string; callback_url: string }
const svc = { reelMode: 'auto' as 'auto' | 'hold', reels: [] as ReelSpec[], osm: {} as Record<string, unknown[]>, provider: { osm: 0, google: 0, failOsmAt: 0, googleCalls: [] as { mask: unknown; key: unknown; region: unknown }[] }, clipMode: 'auto' as 'auto' | 'hold' | 'fail', clips: [] as ClipSpec[], mode: 'auto' as 'auto' | 'hold', jobs: [] as JobSpec[], badSignatures: 0, sourceHashes: new Map<string, string>(), scenarios: ['staggered', 'together', 'staggered'] as const, input: null as (() => AnalysisInput) | null };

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
const putClip = (spec: ClipSpec, rel: string, content: string) => { const [base, query] = spec.upload_url.split('?'); return fetch(`${base}${rel}?${query}`, { method: 'PUT', body: content }); };
const clipDone = (spec: ClipSpec, payload: object) => { const body = JSON.stringify({ token: spec.token, ...payload }); return fetch(spec.callback_url, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-mpc-signature': sign(body) } }); };
const putReel = (spec: ReelSpec, rel: string, content: string) => { const [base, query] = spec.upload_url.split('?'); return fetch(`${base}${rel}?${query}`, { method: 'PUT', body: content }); };
const reelDone = (spec: ReelSpec, payload: object) => { const body = JSON.stringify({ token: spec.token, ...payload }); return fetch(spec.callback_url, { method: 'POST', body, headers: { 'content-type': 'application/json', 'x-mpc-signature': sign(body) } }); };
/** Stand-in for the reel renderer: reads every source with its signed link, uploads a marker as the render, reports the excerpts it "chose". */
async function deliverReel(spec: ReelSpec) {
  for (const s of spec.sources) { const r = await fetch(s.url, { headers: { range: 'bytes=0-9' } }); assert.ok(r.status === 206 || r.status === 200, `the service can read source ${s.id}: ${r.status}`); await r.arrayBuffer(); }
  const segs = spec.segments ?? spec.sources.map((s) => ({ source: s.id, start: 1, end: 6, uncertain: !s.analysed, why: s.analysed ? 'exchange' : 'sound' }));
  assert.equal((await putReel(spec, 'reel.mp4', `REEL[${spec.token}]${'.'.repeat(64)}`)).status, 200);
  assert.equal((await putReel(spec, 'poster.jpg', 'POSTER')).status, 200);
  return reelDone(spec, { ok: true, duration: 1.6 + segs.reduce((n, g) => n + g.end - g.start, 0), width: 720, height: 1280, segments: segs,
    sources: spec.sources.map((s) => ({ id: s.id, duration: 30, has_audio: true, candidates: s.analysed ? s.candidates : [{ start: 1, end: 6, score: 0.7, uncertain: true, why: 'sound' }] })) });
}
/** Stand-in for ffmpeg: the "clip" is a short marker plus a few source bytes, so tests can tell it from the full source. */
async function deliverClip(spec: ClipSpec) {
  const src = await fetch(spec.source_url, { headers: { range: 'bytes=0-39' } });
  assert.ok(src.status === 206 || src.status === 200, 'the service can read the source with its signed URL');
  const head = Buffer.from(await src.arrayBuffer()).subarray(0, 40).toString('latin1');
  assert.equal((await putClip(spec, 'clip.mp4', `CLIP[${spec.start}-${spec.end}]${head}`)).status, 200);
  assert.equal((await putClip(spec, 'poster.jpg', 'POSTER')).status, 200);
  return clipDone(spec, { ok: true, duration: spec.end - spec.start, width: 1280, height: 720 });
}
const waitClip = async (pred: (s: ClipSpec) => boolean) => {
  for (let i = 0; i < 130; i++) { const c = [...svc.clips].reverse().find(pred); if (c) return c; await sleep(300); }
  throw new Error('clip was never dispatched to the media service');
};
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
  ip = `10.${randomBytes(1)[0]}.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
  async req(method: string, path: string, body?: unknown, raw?: Buffer) {
    const res = await fetch(BASE + path, {
      method,
      headers: { 'x-test-ip': this.ip, ...(this.cookie ? { cookie: this.cookie } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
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
  /** A signed-in, verified member. */
  static async create(): Promise<Client> { return (await account('T')).c; }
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
    // upload -> analyze -> report: a general report arrives without any input from the user
    const g = await this.waitFor(up.id, (d) => d.video.status === 'ready' && d.report?.current, 'general report');
    await this.ok('POST', `/api/videos/${up.id}/identity`, { me: [1], partner: [2], opp1: [3], opp2: [4] });
    await this.waitFor(up.id, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev > g.report.rev, 'first personal report (awaiting confirmation)');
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
    // discovery providers (Overpass, Places): counted, so a test can prove which code paths call them
    if (req.url === '/overpass') {
      svc.provider.osm++;
      if (svc.provider.osm === svc.provider.failOsmAt) { res.writeHead(500).end('busy'); return; }
      const south = /\(([\d.]+),/.exec(decodeURIComponent(body.slice(5)))?.[1] ?? '';
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ elements: svc.osm[south] ?? [] }));
      return;
    }
    if (req.url === '/places') {
      svc.provider.google++;
      const b = JSON.parse(body);
      svc.provider.googleCalls.push({ mask: req.headers['x-goog-fieldmask'], key: req.headers['x-goog-api-key'], region: b.regionCode });
      const low = b.locationRestriction.rectangle.low;
      const telAviv = low.latitude === 32.03 && low.longitude === 34.74;
      const ids = (from: number, n: number) => Array.from({ length: n }, (_, i) => ({ id: `ChIJ_test_tlv_${String(from + i).padStart(3, '0')}` }));
      let out: object = { places: [] };
      if (telAviv && b.textQuery === 'פאדל') { const page = b.pageToken ? Number(String(b.pageToken).slice(1)) : 0; out = { places: ids(page * 20, 20), nextPageToken: `p${page + 1}` }; }
      else if (telAviv) out = { places: ids(0, 5) };
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
      return;
    }
    const m = /^t=(\d+),v1=([0-9a-f]+)$/.exec(String(req.headers['x-mpc-signature'] ?? ''));
    if (!m || sign(body, Number(m[1])) !== req.headers['x-mpc-signature']) { svc.badSignatures++; res.writeHead(401).end(); return; }
    if (req.method === 'POST' && req.url === '/v1/jobs') {
      const spec = JSON.parse(body) as JobSpec;
      svc.jobs.push(spec);
      res.writeHead(202, { 'content-type': 'application/json' }).end('{"accepted":true}');
      if (svc.mode === 'auto') deliver(spec).catch((e) => console.error('fake service', e));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/reels') {
      const spec = JSON.parse(body) as ReelSpec;
      svc.reels.push(spec);
      res.writeHead(202, { 'content-type': 'application/json' }).end('{"accepted":true}');
      if (svc.reelMode === 'auto') deliverReel(spec).catch((e) => console.error('fake reel service', e));
      return;
    }
    if (req.method === 'POST' && req.url === '/v1/clips') {
      const spec = JSON.parse(body) as ClipSpec;
      svc.clips.push(spec);
      res.writeHead(202, { 'content-type': 'application/json' }).end('{"accepted":true}');
      if (svc.clipMode === 'auto') deliverClip(spec).catch((e) => console.error('fake clip service', e));
      if (svc.clipMode === 'fail') clipDone(spec, { ok: false, error: 'ffmpeg clip failed', retryable: false }).catch(() => undefined);
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  }).listen(SERVICE_PORT, '127.0.0.1');
  worker = await unstable_dev('src/worker/index.ts', {
    config: 'wrangler.jsonc', ip: '127.0.0.1', port: WORKER_PORT, persistTo: persist, envFiles: ['test/test.vars'], logLevel: 'error',
    vars: { PUBLIC_BASE_URL: BASE, MEDIA_SERVICE_URL: `http://127.0.0.1:${SERVICE_PORT}`, ENVIRONMENT: 'local', ADMIN_USERNAMES: 'someone_else, VenueAdmin',
      OVERPASS_URL: `http://127.0.0.1:${SERVICE_PORT}/overpass`, PLACES_URL: `http://127.0.0.1:${SERVICE_PORT}/places`, GOOGLE_PLACES_API_KEY: 'test-places-key', VENUE_SYNC_GOOGLE: 'on', VENUE_SYNC_REQUEST_CAP: '10' },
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

  // the normal flow needs nothing from the user: a general report (no player selected) is built automatically
  const ni = await c.waitFor(v.videoId, (d) => d.video.status === 'ready' && d.report?.current, 'general report');
  assert.equal(svc.sourceHashes.get(v.videoId), createHash('sha256').update(buf).digest('hex'), 'the service received exactly the uploaded bytes');
  assert.equal(ni.points.length, 3, 'point proposals are stored');
  assert.equal(ni.video.identity, null);
  assert.equal(ni.report.data.general, true, 'without a selected player the report is a general one');
  assert.equal(ni.report.data.findings.length + ni.report.data.priorities.length, 0, 'nothing tactical: no interval is confirmed play');
  assert.deepEqual(ni.report.data.sections.map((s: any) => s.key), ['court', 'players', 'play', 'ball'], 'the report says what was measured and what is missing');
  assert.equal(ni.report.data.sections.find((s: any) => s.key === 'play').status, 'missing');
  const sel = await c.ok('GET', `/api/videos/${v.videoId}/selection`);
  assert.equal(sel.tracks.length, 4);
  assert.equal((await c.req('POST', `/api/videos/${v.videoId}/identity`, { me: [1], partner: [99] })).status, 400, 'unknown track rejected');
  assert.equal((await c.req('POST', `/api/videos/${v.videoId}/identity`, { me: [1], partner: [1] })).status, 400, 'same track twice rejected');
  await c.ok('POST', `/api/videos/${v.videoId}/identity`, { me: [1], partner: [2], opp1: [3], opp2: [4] });

  // audio-proposed intervals are only candidates: the first report coaches nothing and asks for confirmation
  const d0 = await c.waitFor(v.videoId, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev > ni.report.rev, 'personal report');
  assert.equal(d0.report.data.general, false);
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
  assert.ok(['analyzing', 'ready'].includes((await c.detail(up.id)).video.status), 'analysis starts without waiting for a player selection');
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

// ---- accounts: e-mail sign-in, verification codes, profile, level, private doubles sharing -------------
const uname = (base: string) => `${base}_${randomBytes(3).toString('hex')}`;
const PW = 'correct horse 1';
const mailsTo = async (to: string) => (await new Client().ok('GET', `/api/_local/outbox?to=${encodeURIComponent(to)}`)).mails as { subject: string; body: string }[];
/** The code in the newest mail to this address, or null when that mail carries no code. */
const lastCode = async (to: string) => { const m = await mailsTo(to); assert.ok(m.length, `a mail was written for ${to}`); return /(?<!\d)(\d{6})(?!\d)/.exec(m[0].body)?.[1] ?? null; };
const lastMailToken = async (to: string) => /#\/account\/reset\/([\w-]+)/.exec((await mailsTo(to))[0].body)![1];
const details = (fullName: string, email: string) => ({ email, password: PW, fullName, age: 30, gender: 'male', hand: 'right' });
/** A member: registered and verified with the code from the mail. */
async function account(base: string, displayName?: string, c = new Client()) {
  const handle = uname(base);
  const email = `${handle.toLowerCase()}@example.test`;
  const reg = await c.ok('POST', '/api/auth/register', details(handle, email));
  assert.equal(reg.state, 'unverified');
  let me = await c.ok('POST', '/api/auth/code', { code: await lastCode(email) });
  assert.equal(me.state, 'verified');
  if (displayName) me = await c.ok('PUT', '/api/profile', { displayName, city: null, age: 30, gender: 'male', hand: 'right', style: null, visibility: me.visibility, courtIds: [] });
  return { c, username: me.username as string, me, email };
}
/** A device as it exists from before accounts were required: an anonymous cookie that owns the given videos. */
async function legacyDevice(videoIds: string[] = []) { const c = new Client(); await c.ok('POST', '/api/_local/legacy', { videoIds }); return c; }

test('sign-in gate: no session and unverified sessions reach nothing but the sign-in flow', async () => {
  const out = new Client();
  assert.deepEqual(await out.ok('GET', '/api/me'), { state: 'none', deviceAnalyses: 0, mailAvailable: true });
  assert.equal(out.cookie, '', 'looking at the entry screen creates no session');
  const gated: [string, string, unknown?][] = [
    ['GET', '/api/videos'], ['POST', '/api/videos', { filename: 'a.mp4', size: 10, contentType: 'video/mp4', mode: 'points', focus: [], level: 'beginner' }],
    ['GET', '/api/profile'], ['PUT', '/api/profile', {}], ['GET', '/api/courts?q=a'], ['POST', '/api/level', { answers: {} }], ['GET', '/api/users/someone'],
    ['GET', '/api/feed'], ['POST', '/api/posts', {}], ['GET', '/api/chat'], ['GET', '/api/chat/unread'], ['GET', '/api/blocks'], ['GET', '/api/shares/abc'], ['POST', '/api/shares/abc/accept'],
  ];
  for (const [m, p, b] of gated) { const r = await out.req(m, p, b); assert.equal(r.status, 401, `${m} ${p} signed out`); assert.equal(r.data.error, 'sign_in_required'); }
  for (const p of ['/api/auth/code', '/api/auth/code/resend', '/api/auth/email', '/api/auth/password']) assert.equal((await out.req('POST', p, { code: '123456', email: 'a@example.test' })).status, 401, p);

  const c = new Client();
  const email = `${uname('gate').toLowerCase()}@example.test`;
  await c.ok('POST', '/api/auth/register', details('Gate Keeper', email));
  for (const [m, p, b] of gated) { const r = await c.req(m, p, b); assert.equal(r.status, 403, `${m} ${p} before verification`); assert.equal(r.data.error, 'email_unverified'); }
  await c.ok('POST', '/api/auth/code', { code: await lastCode(email) });
  assert.equal((await c.req('GET', '/api/videos')).status, 200);
  assert.equal((await c.req('GET', '/api/feed')).status, 200);
});

test('registration: required details, a mailed code, wrong, expired and replaced codes, single use', async () => {
  const c = new Client();
  const email = `${uname('reg').toLowerCase()}@example.test`;
  const good = details('דנה כהן', email);
  for (const [bad, error] of [
    [{ ...good, password: 'short' }, 'weak_password'], [{ ...good, email: 'not-an-address' }, 'invalid_email'], [{ ...good, fullName: ' ' }, 'invalid_details'],
    [{ ...good, age: 5 }, 'invalid_details'], [{ ...good, age: undefined }, 'invalid_details'], [{ ...good, gender: 'other' }, 'invalid_details'],
    [{ ...good, gender: undefined }, 'invalid_details'], [{ ...good, hand: 'both' }, 'invalid_details'], [{ ...good, hand: undefined }, 'invalid_details'],
  ] as [object, string][]) {
    const r = await c.req('POST', '/api/auth/register', bad);
    assert.equal(r.status, 400); assert.equal(r.data.error, error);
  }
  assert.equal((await mailsTo(email)).length, 0, 'a rejected form sends nothing');

  const reg = await c.req('POST', '/api/auth/register', { ...good, email: email.toUpperCase() });
  assert.equal(reg.status, 201);
  assert.equal(reg.data.state, 'unverified');
  assert.equal(reg.data.email, email, 'the address is stored in lower case');
  assert.equal(reg.data.codeSent, true);
  assert.ok(reg.data.resendIn > 50 && reg.data.resendIn <= 60);
  assert.ok(!('id' in reg.data) && !JSON.stringify(reg.data).includes(PW));
  const [mail] = await mailsTo(email);
  const code1 = (await lastCode(email))!;
  assert.match(mail.subject, /VolleyAlley/);
  assert.ok(mail.subject.includes(code1) && /[֐-׿]/.test(mail.subject), 'a Hebrew, branded mail carrying the code');
  assert.equal((await c.ok('GET', '/api/me')).state, 'unverified', 'registering alone grants nothing');

  // wrong code: rejected, and counted
  const wrong = code1 === '000000' ? '000001' : '000000';
  const w = await c.req('POST', '/api/auth/code', { code: wrong });
  assert.equal(w.status, 400); assert.equal(w.data.error, 'wrong_code');
  assert.equal((await c.req('POST', '/api/auth/code', { code: '12' })).data.error, 'wrong_code');
  // resend is limited to once a minute
  const early = await c.req('POST', '/api/auth/code/resend');
  assert.equal(early.status, 429); assert.equal(early.data.error, 'resend_wait');
  assert.equal((await mailsTo(email)).length, 1);
  // expired: the right code no longer works
  await c.ok('POST', '/api/_local/expire-code');
  const exp = await c.req('POST', '/api/auth/code', { code: code1 });
  assert.equal(exp.status, 400); assert.equal(exp.data.error, 'code_expired');
  assert.equal((await c.ok('GET', '/api/me')).codeSent, false);
  // resend: a new code, and only the new one works
  const again = await c.ok('POST', '/api/auth/code/resend');
  assert.equal(again.codeSent, true);
  const code2 = (await lastCode(email))!;
  assert.equal((await mailsTo(email)).length, 2);
  if (code2 !== code1) assert.equal((await c.req('POST', '/api/auth/code', { code: code1 })).data.error, 'wrong_code', 'the previous code was invalidated');
  // a code belongs to its account: another unverified account cannot redeem it
  const thief = new Client();
  await thief.ok('POST', '/api/auth/register', details('Other Person', `${uname('thief').toLowerCase()}@example.test`));
  assert.equal((await thief.req('POST', '/api/auth/code', { code: code2 })).data.error, 'wrong_code');

  const me = await c.ok('POST', '/api/auth/code', { code: code2 });
  assert.equal(me.state, 'verified');
  assert.equal(me.email, email); assert.equal(me.emailVerified, true);
  assert.equal(me.displayName, 'דנה כהן'); assert.equal(me.age, 30); assert.equal(me.gender, 'male'); assert.equal(me.hand, 'right');
  assert.match(me.username, /^player\d{4,}$/, 'the community handle is not derived from the address');
  assert.equal((await c.req('POST', '/api/auth/code', { code: code2 })).data.error, 'code_expired', 'a code works once');
  assert.equal((await c.req('POST', '/api/auth/register', good)).status, 409, 'a signed-in member cannot register again');

  // required details are private by default
  const { c: viewer } = await account('Viewer');
  const pub = await viewer.ok('GET', `/api/users/${encodeURIComponent(me.username)}`);
  assert.equal(pub.displayName, 'דנה כהן');
  assert.equal(pub.age, null); assert.equal(pub.gender, null); assert.equal(pub.hand, null);
  assert.ok(!JSON.stringify(pub).includes('example.test') && !('email' in pub));
  await c.ok('PUT', '/api/profile', { displayName: 'דנה כהן', city: null, age: 30, gender: 'male', hand: 'right', style: null, visibility: { hand: true }, courtIds: [] });
  assert.equal((await viewer.ok('GET', `/api/users/${encodeURIComponent(me.username)}`)).hand, 'right', 'shown once the owner chooses to');
});

test('codes: attempts are limited, resends are limited, the address can be corrected', async () => {
  const c = new Client();
  const email = `${uname('lim').toLowerCase()}@example.test`;
  await c.ok('POST', '/api/auth/register', details('Limit Tester', email));
  const code = (await lastCode(email))!;
  const wrong = code === '111111' ? '222222' : '111111';
  const seen: string[] = [];
  for (let i = 0; i < 5; i++) seen.push((await c.req('POST', '/api/auth/code', { code: wrong })).data.error);
  assert.deepEqual(seen, ['wrong_code', 'wrong_code', 'wrong_code', 'wrong_code', 'code_locked']);
  const locked = await c.req('POST', '/api/auth/code', { code });
  assert.equal(locked.status, 429); assert.equal(locked.data.error, 'code_locked', 'after five wrong guesses even the right code is refused');
  assert.equal((await c.ok('GET', '/api/me')).state, 'unverified');
  // parallel guesses cannot get past the limit either
  await c.ok('POST', '/api/_local/expire-code');
  await c.ok('POST', '/api/auth/code/resend');
  const burst = await Promise.all(Array.from({ length: 12 }, () => c.req('POST', '/api/auth/code', { code: wrong })));
  assert.equal(burst.filter((r) => r.data.error === 'wrong_code').length <= 5, true);
  assert.equal((await c.req('POST', '/api/auth/code', { code: (await lastCode(email))! })).status, 429);

  // five codes an hour for one account
  let last = 200, sent = 2;
  for (let i = 0; i < 6 && last === 200; i++) { await c.ok('POST', '/api/_local/expire-code'); const r = await c.req('POST', '/api/auth/code/resend'); last = r.status; if (r.status === 200) sent++; else assert.equal(r.data.error, 'too_many_codes'); }
  assert.equal(last, 429);
  assert.equal(sent, 5);

  // a mistyped address is corrected without waiting; the code sent to the first address stops working
  const d = new Client();
  const typo = `${uname('typo').toLowerCase()}@example.test`, right = `${uname('right').toLowerCase()}@example.test`;
  await d.ok('POST', '/api/auth/register', details('Typo Fixer', typo));
  const oldCode = (await lastCode(typo))!;
  assert.equal((await d.req('POST', '/api/auth/email', { email: 'nope' })).data.error, 'invalid_email');
  const ch = await d.ok('POST', '/api/auth/email', { email: right });
  assert.equal(ch.state, 'unverified'); assert.equal(ch.email, right);
  const newCode = (await lastCode(right))!;
  if (oldCode !== newCode) assert.equal((await d.req('POST', '/api/auth/code', { code: oldCode })).data.error, 'wrong_code');
  const me = await d.ok('POST', '/api/auth/code', { code: newCode });
  assert.equal(me.email, right);
  assert.equal((await new Client().req('POST', '/api/auth/login', { email: typo, password: PW })).status, 401, 'the mistyped address is not a sign-in name');

  // registrations from one network address are limited
  const ip = `10.9.${randomBytes(1)[0]}.${randomBytes(1)[0]}`;
  let st = 0;
  for (let i = 0; i < 11; i++) { const x = new Client(); x.ip = ip; st = (await x.req('POST', '/api/auth/register', details('Flood', `${uname('flood').toLowerCase()}@example.test`))).status; }
  assert.equal(st, 429);
});

test('an address has one account: no enumeration at registration, first verification wins', async () => {
  const { email, c: owner } = await account('Owner1');
  const before = (await mailsTo(email)).length;
  const dup = new Client();
  const r = await dup.req('POST', '/api/auth/register', { ...details('Someone Else', email), password: 'another password 9' });
  assert.equal(r.status, 201);
  assert.deepEqual(Object.keys(r.data).sort(), ['codeSent', 'displayName', 'email', 'mailAvailable', 'resendIn', 'state'], 'the same answer as for a free address');
  assert.equal(r.data.state, 'unverified');
  const mails = await mailsTo(email);
  assert.equal(mails.length, before + 1);
  assert.equal(await lastCode(email), null, 'the owner gets a notice, not a code');
  for (const code of ['000000', '123456']) assert.ok((await dup.req('POST', '/api/auth/code', { code })).status >= 400);
  assert.equal((await dup.req('GET', '/api/videos')).status, 403);
  assert.equal((await new Client().req('POST', '/api/auth/login', { email, password: 'another password 9' })).status, 401, 'the second password never opens the first account');
  assert.equal((await owner.ok('GET', '/api/me')).email, email);

  // two unfinished registrations for one address: whoever proves the mailbox first owns it
  const shared = `${uname('race').toLowerCase()}@example.test`;
  const a = new Client(), b = new Client();
  await a.ok('POST', '/api/auth/register', details('First', shared));
  const codeA = (await lastCode(shared))!;
  await b.ok('POST', '/api/auth/register', details('Second', shared));
  const codeB = (await lastCode(shared))!;
  assert.equal((await a.ok('POST', '/api/auth/code', { code: codeA })).state, 'verified');
  assert.ok((await b.req('POST', '/api/auth/code', { code: codeB })).status >= 400);
  assert.equal((await b.ok('GET', '/api/me')).state, 'unverified');
});

test('sessions: sign-in with e-mail and password, a second device, sign-out, password reset and change', async () => {
  svc.mode = 'auto';
  const { c: a, email, me } = await account('Dana');
  const up = await a.upload();
  // a second device signs in with the same address and sees the same account
  const b = new Client();
  const bad = await b.req('POST', '/api/auth/login', { email, password: 'wrong password' });
  assert.equal(bad.status, 401); assert.equal(bad.data.error, 'bad_credentials');
  assert.equal((await b.req('POST', '/api/auth/login', { email: 'nobody@example.test', password: PW })).data.error, 'bad_credentials', 'the same answer for an unknown address');
  const lb = await b.ok('POST', '/api/auth/login', { email: ` ${email.toUpperCase()} `, password: PW });
  assert.equal(lb.state, 'verified'); assert.equal(lb.username, me.username);
  assert.ok((await b.ok('GET', '/api/videos')).videos.some((v: any) => v.id === up.id));
  assert.notEqual(a.cookie, b.cookie, 'each device has its own session');
  assert.equal((await new Client().req('POST', '/api/auth/login', { email: me.username, password: PW })).status, 401, 'a verified account signs in with its address, not its handle');

  // sign-out ends that session on the server; the other device stays signed in
  const live = b.cookie;
  await b.ok('POST', '/api/auth/logout');
  const replay = new Client(); replay.cookie = live;
  assert.equal((await replay.ok('GET', '/api/me')).state, 'none');
  assert.equal((await replay.req('GET', '/api/videos')).status, 401, 'a signed-out session token is dead');
  assert.equal((await a.req('GET', '/api/videos')).status, 200);

  // an unverified registration that signs in again is still held at the code screen
  const u = new Client();
  const pending = `${uname('pend').toLowerCase()}@example.test`;
  await u.ok('POST', '/api/auth/register', details('Pending Person', pending));
  const u2 = new Client();
  assert.equal((await u2.ok('POST', '/api/auth/login', { email: pending, password: PW })).state, 'unverified');
  assert.equal((await u2.req('GET', '/api/videos')).status, 403);
  assert.equal((await u2.ok('POST', '/api/auth/code', { code: await lastCode(pending) })).state, 'verified', 'the code can be entered on another device');

  // recovery: a single-use link to the verified address; it signs every device out
  const guest = new Client();
  await guest.ok('POST', '/api/auth/recover', { email });
  await guest.ok('POST', '/api/auth/recover', { email: 'nobody@example.test' });
  const reset = await lastMailToken(email);
  assert.equal((await guest.req('POST', '/api/auth/reset', { token: reset, password: 'short' })).status, 400);
  await guest.ok('POST', '/api/auth/reset', { token: reset, password: 'new password 22' });
  assert.equal((await guest.req('POST', '/api/auth/reset', { token: reset, password: 'another pass 33' })).status, 400, 'a reset link works once');
  assert.equal((await a.req('GET', '/api/videos')).status, 401, 'a reset signs every device out');
  assert.equal((await guest.req('POST', '/api/auth/login', { email, password: PW })).status, 401);
  assert.equal((await guest.ok('POST', '/api/auth/login', { email, password: 'new password 22' })).state, 'verified');

  // changing the password keeps this device and signs the others out
  const d2 = new Client();
  await d2.ok('POST', '/api/auth/login', { email, password: 'new password 22' });
  assert.equal((await guest.req('POST', '/api/auth/password', { current: 'nope', next: 'third password 4' })).status, 401);
  await guest.ok('POST', '/api/auth/password', { current: 'new password 22', next: 'third password 4' });
  assert.equal((await d2.req('GET', '/api/videos')).status, 401);
  assert.equal((await guest.req('GET', '/api/videos')).status, 200);

  // a member changes the address: password again, and the old address stays until the new one is verified
  const next = `${uname('moved').toLowerCase()}@example.test`;
  assert.equal((await guest.req('POST', '/api/auth/email', { email: next, password: 'nope' })).status, 401);
  assert.equal((await guest.req('POST', '/api/auth/email', { email, password: 'third password 4' })).data.error, 'same_email');
  const ch = await guest.ok('POST', '/api/auth/email', { email: next, password: 'third password 4' });
  assert.equal(ch.state, 'verified'); assert.equal(ch.email, email); assert.equal(ch.pendingEmail, next);
  assert.equal((await guest.req('GET', '/api/videos')).status, 200, 'still a member while the new address waits');
  assert.equal((await new Client().req('POST', '/api/auth/login', { email: next, password: 'third password 4' })).status, 401);
  const moved = await guest.ok('POST', '/api/auth/code', { code: await lastCode(next) });
  assert.equal(moved.email, next); assert.equal(moved.pendingEmail, null);
  assert.equal((await new Client().req('POST', '/api/auth/login', { email, password: 'third password 4' })).status, 401, 'the old address no longer signs in');
  assert.equal((await new Client().ok('POST', '/api/auth/login', { email: next, password: 'third password 4' })).state, 'verified');
  // and a started change can be cancelled
  await guest.ok('POST', '/api/auth/email', { email: `${uname('never').toLowerCase()}@example.test`, password: 'third password 4' });
  await guest.ok('POST', '/api/auth/email/cancel');
  assert.equal((await guest.ok('GET', '/api/me')).pendingEmail, null);

  // repeated wrong passwords are throttled
  const { email: victim } = await account('Lock');
  const att = new Client();
  let st = 0;
  for (let i = 0; i < 9; i++) st = (await att.req('POST', '/api/auth/login', { email: victim, password: `guess ${i}` })).status;
  assert.equal(st, 429);
  assert.equal((await att.req('POST', '/api/auth/login', { email: victim, password: PW })).status, 429);
});

test('existing accounts: a username-only account adds and verifies an address; device analyses are kept', async () => {
  svc.mode = 'auto';
  // a video that exists from before; the hook hands it to a row shaped like production's older accounts
  const { c: seed } = await account('Seed');
  const v1 = (await seed.upload()).id, v2 = (await seed.upload()).id, v3 = (await seed.upload()).id;
  const username = uname('Old');
  await new Client().ok('POST', '/api/_local/legacy', { username, password: 'old password 1', videoIds: [v1] });

  const c = new Client();
  assert.equal((await c.req('POST', '/api/auth/login', { email: username, password: 'wrong' })).status, 401);
  const li = await c.ok('POST', '/api/auth/login', { email: username.toUpperCase(), password: 'old password 1' });
  assert.equal(li.state, 'unverified'); assert.equal(li.email, null); assert.equal(li.displayName, username);
  assert.equal((await c.req('GET', '/api/videos')).status, 403, 'its analyses wait behind the verified address');
  assert.equal((await c.req('POST', '/api/auth/code/resend')).data.error, 'no_email');
  const email = `${username.toLowerCase()}@example.test`;
  const st = await c.ok('POST', '/api/auth/email', { email });
  assert.equal(st.state, 'unverified'); assert.equal(st.email, email); assert.equal(st.codeSent, true);
  const me = await c.ok('POST', '/api/auth/code', { code: await lastCode(email) });
  assert.equal(me.state, 'verified'); assert.equal(me.username, username); assert.equal(me.email, email);
  assert.deepEqual((await c.ok('GET', '/api/videos')).videos.map((v: any) => v.id), [v1], 'the account and its analyses are unchanged');
  assert.equal((await new Client().req('POST', '/api/auth/login', { email: username, password: 'old password 1' })).status, 401, 'from now on it signs in with the address');
  assert.equal((await new Client().ok('POST', '/api/auth/login', { email, password: 'old password 1' })).state, 'verified');
  // an address that already belongs to a member cannot be taken over this way
  const other = uname('Old2');
  await new Client().ok('POST', '/api/_local/legacy', { username: other, password: 'old password 2' });
  const o = new Client();
  await o.ok('POST', '/api/auth/login', { email: other, password: 'old password 2' });
  await o.ok('POST', '/api/auth/email', { email });
  assert.equal(await lastCode(email), null);
  assert.ok((await o.req('POST', '/api/auth/code', { code: '123456' })).status >= 400);

  // a device that analysed videos before accounts were required: registering from it keeps them
  const dev = await legacyDevice([v2]);
  const cookie = dev.cookie;
  assert.deepEqual(await dev.ok('GET', '/api/me'), { state: 'none', deviceAnalyses: 1, mailAvailable: true });
  assert.equal((await dev.req('GET', '/api/videos')).status, 401, 'the device cookie alone opens nothing');
  assert.equal((await dev.req('GET', `/api/videos/${v2}`)).status, 401);
  const devMail = `${uname('dev').toLowerCase()}@example.test`;
  await dev.ok('POST', '/api/auth/register', details('Device Owner', devMail));
  assert.notEqual(dev.cookie, cookie);
  await dev.ok('POST', '/api/auth/code', { code: await lastCode(devMail) });
  assert.deepEqual((await dev.ok('GET', '/api/videos')).videos.map((v: any) => v.id), [v2]);
  const stale = new Client(); stale.cookie = cookie;
  assert.equal((await stale.ok('GET', '/api/me')).deviceAnalyses, 0, 'the old device token is no longer tied to anything');
  // ...and signing in to an existing account from such a device moves them only when asked
  const dev2 = await legacyDevice([v3]);
  const li2 = await dev2.ok('POST', '/api/auth/login', { email, password: 'old password 1', claim: true });
  assert.equal(li2.claimed, 1);
  assert.deepEqual((await dev2.ok('GET', '/api/videos')).videos.map((v: any) => v.id).sort(), [v1, v3].sort());
  assert.ok(!(await seed.ok('GET', '/api/videos')).videos.length);
});

test('profile, courts and level: members see only what the owner shows', async () => {
  const { c: a, username } = await account('Noa', 'נועה');
  const { c: b } = await account('Tal');
  const anon = new Client();
  const courts = (await a.ok('GET', '/api/courts?q=padel')).courts;
  assert.ok(courts.length >= 2 && courts.every((x: any) => x.status === 'active'));
  const sug = (await a.ok('POST', '/api/courts/suggest', { name: `Court ${username}` })).court;
  assert.equal(sug.status, 'suggested');
  assert.ok(!(await b.ok('GET', `/api/courts?q=${encodeURIComponent(username)}`)).courts.length, 'a suggestion is not in the shared directory until approved');
  assert.equal((await anon.req('POST', '/api/courts/suggest', { name: 'Somewhere' })).status, 401);
  const profile = { displayName: 'נועה', city: 'חיפה', age: 31, gender: 'female', hand: 'left', style: 'defense', visibility: {}, courtIds: [courts[0].id, sug.id] };
  assert.equal((await b.req('PUT', '/api/profile', { ...profile, courtIds: [sug.id] })).status, 400, 'a pending suggestion of another member cannot be used');
  assert.equal((await a.req('PUT', '/api/profile', { ...profile, age: 3 })).status, 400);
  assert.equal((await anon.req('PUT', '/api/profile', profile)).status, 401);
  const me = await a.ok('PUT', '/api/profile', profile);
  assert.equal(me.courts.length, 2);

  assert.equal((await a.req('POST', '/api/level', { answers: { experience: 2, consistency: 9, glass: 0, net: 1, pair: 2 } })).status, 400);
  const lvl = (await a.ok('POST', '/api/level', { answers: { experience: 2, consistency: 2, glass: 0, net: 1, pair: 2 } })).level;
  assert.equal(lvl.level, 2);
  assert.equal(lvl.priority, 'glass');
  assert.equal(lvl.clips, 0);

  const pub = await b.ok('GET', `/api/users/${username}`);
  assert.equal(pub.displayName, 'נועה');
  assert.equal(pub.city, 'חיפה');
  assert.equal(pub.hand, null, 'dominant hand is hidden unless the owner shows it');
  assert.equal(pub.age, null, 'age is hidden unless the owner shows it');
  assert.equal(pub.gender, null);
  assert.equal(pub.videoCount, null);
  assert.equal(pub.level.level, 2);
  assert.deepEqual(Object.keys(pub.level).sort(), ['level', 'source'], 'no questionnaire answers in the community profile');
  assert.ok(!JSON.stringify(pub).includes('example.test') && !('email' in pub) && !('id' in pub), 'no contact or account details');
  assert.equal((await anon.req('GET', `/api/users/${username}`)).status, 401, 'community profiles are for members');

  await a.ok('PUT', '/api/profile', { ...profile, visibility: { age: true, city: false, level: false, courts: false } });
  const pub2 = await b.ok('GET', `/api/users/${username}`);
  assert.equal(pub2.age, 31);
  assert.equal(pub2.city, null);
  assert.equal(pub2.level, null);
  assert.equal(pub2.courts, null);
  // reassessment replaces the estimate
  assert.equal((await a.ok('POST', '/api/level', { answers: { experience: 4, consistency: 4, glass: 4, net: 4, pair: 4 } })).level.level, 5, 'a questionnaire alone stops at 5.0');
  assert.equal((await a.ok('GET', '/api/me')).level.level, 5);
});

test('doubles sharing: one invite, one partner, a personal report each, no access for anyone else', async () => {
  svc.mode = 'auto';
  const { c: owner } = await account('Owner', 'עומר');
  const { c: partner } = await account('Partner');
  const { c: third } = await account('Third');
  const v = await owner.toReport();
  const jobsBefore = svc.jobs.length;
  const ownerReport = v.d.report.data;
  assert.equal((await third.req('POST', `/api/videos/${v.id}/shares`)).status, 404, 'only the owner can invite');
  const sh = await owner.ok('POST', `/api/videos/${v.id}/shares`);
  assert.match(sh.url, /#\/join\/[\w-]{20,}$/);
  const inv = await partner.ok('GET', `/api/shares/${sh.token}`);
  assert.equal(inv.ownerName, 'עומר');
  assert.deepEqual(Object.keys(inv).sort(), ['acceptedVideoId', 'createdAt', 'duration', 'own', 'ownerName'], 'the invite preview exposes no video id, report or media');
  assert.equal((await owner.req('POST', `/api/shares/${sh.token}/accept`)).status, 409, 'the owner cannot join their own invite');
  assert.equal((await partner.req('GET', `/api/videos/${v.id}`)).status, 404, 'an invite alone gives no access to the original');

  // two people racing for the same link: exactly one gets in
  const race = await Promise.all([partner.req('POST', `/api/shares/${sh.token}/accept`), third.req('POST', `/api/shares/${sh.token}/accept`)]);
  assert.deepEqual(race.map((r) => r.status).sort(), [201, 410]);
  const [win, lose] = race[0].status === 201 ? [partner, third] : [third, partner];
  const copyId = (race[0].status === 201 ? race[0] : race[1]).data.videoId as string;
  assert.equal((await lose.req('GET', `/api/shares/${sh.token}`)).status, 410);
  assert.equal((await lose.req('GET', `/api/videos/${copyId}`)).status, 404);
  assert.equal((await win.ok('POST', `/api/shares/${sh.token}/accept`)).videoId, copyId, 'opening the link again returns the same analysis');

  // the partner gets their own analysis of the same processed media, without a second processing job
  const g = await win.waitFor(copyId, (d) => d.video.status === 'ready' && d.report?.current, 'partner general report');
  assert.equal(g.video.shared, true);
  assert.equal(g.video.identity, null, 'the player selection of the owner does not carry over');
  assert.equal(g.report.data.general, true);
  assert.equal(g.points.length, v.d.points.length);
  assert.equal(svc.jobs.length, jobsBefore, 'the video is not processed again');
  assert.equal((await win.ok('GET', `/api/videos/${copyId}/selection`)).tracks.length, 4);
  await win.ok('POST', `/api/videos/${copyId}/identity`, { me: [2], partner: [1], opp1: [3], opp2: [4] });
  await win.waitFor(copyId, (x) => x.video.status === 'ready' && x.report?.current && x.report.rev > g.report.rev, 'partner personal report');
  const pd = await win.confirmPoints(copyId);
  assert.equal(pd.report.data.general, false);
  assert.deepEqual(pd.video.identity.me, [2]);
  const od = await owner.detail(v.id);
  assert.deepEqual(od.video.identity.me, [1], 'the choices of the partner never change the analysis of the owner');
  assert.deepEqual(od.report.data.findings.map((f: any) => f.type), ownerReport.findings.map((f: any) => f.type));
  // shared pair findings appear for both players
  const pair = (r: any) => r.patterns.filter((p: any) => p.type === 'staggered_advance').map((p: any) => p.occurrences);
  assert.deepEqual(pair(pd.report.data), pair(od.report.data));

  const { urls } = await win.ok('GET', `/api/videos/${copyId}/media-urls?names=playback.mp4`);
  assert.equal((await fetch(BASE + urls['playback.mp4'], { headers: { range: 'bytes=0-9' } })).status, 206, 'the partner plays the video through their own signed URL');
  assert.equal((await win.req('POST', `/api/videos/${copyId}/shares`)).status, 403, 'a shared analysis cannot be shared onward');
  assert.equal((await win.ok('GET', '/api/me')).videoCount, 0, 'a shared analysis is not an upload');
  const mine = (await win.ok('GET', '/api/videos')).videos.find((x: any) => x.id === copyId);
  assert.equal(mine.shared_from, 'עומר');
  assert.equal((await owner.ok('GET', '/api/videos')).videos.find((x: any) => x.id === v.id).shared_with, 1);
  const list = (await owner.ok('GET', `/api/videos/${v.id}/shares`)).shares;
  assert.equal(list.length, 1);
  assert.ok(list[0].accepted_at && !('token' in list[0]) && !('token_hash' in list[0]));

  // the partner deleting their copy leaves the video and media of the owner intact
  await win.ok('DELETE', `/api/videos/${copyId}`);
  const ou = await owner.ok('GET', `/api/videos/${v.id}/media-urls?names=playback.mp4`);
  assert.equal((await fetch(BASE + ou.urls['playback.mp4'], { headers: { range: 'bytes=0-9' } })).status, 206);
  assert.equal((await owner.ok('GET', `/api/videos/${v.id}/shares`)).shares.length, 0);

  // revoking removes the access and report of the partner; the original is untouched
  const sh2 = await owner.ok('POST', `/api/videos/${v.id}/shares`);
  const c2 = (await lose.ok('POST', `/api/shares/${sh2.token}/accept`)).videoId;
  await lose.waitFor(c2, (d) => d.video.status === 'ready' && d.report?.current, 'second partner report');
  assert.equal((await win.req('DELETE', `/api/videos/${v.id}/shares/${sh2.id}`)).status, 404, 'only the owner can revoke');
  await owner.ok('DELETE', `/api/videos/${v.id}/shares/${sh2.id}`);
  assert.equal((await lose.req('GET', `/api/videos/${c2}`)).status, 404);
  assert.equal((await lose.req('GET', `/api/shares/${sh2.token}`)).status, 404);
  assert.equal((await lose.req('GET', `/api/videos/${c2}/media-urls?names=playback.mp4`)).status, 404, 'no new playback URLs after revocation');
  assert.equal((await owner.detail(v.id)).report.current, true);

  // an unaccepted link can be revoked; deleting the original removes every copy
  const sh3 = await owner.ok('POST', `/api/videos/${v.id}/shares`);
  await owner.ok('DELETE', `/api/videos/${v.id}/shares/${sh3.id}`);
  assert.equal((await win.req('POST', `/api/shares/${sh3.token}/accept`)).status, 404);
  const sh4 = await owner.ok('POST', `/api/videos/${v.id}/shares`);
  const c4 = (await win.ok('POST', `/api/shares/${sh4.token}/accept`)).videoId;
  await owner.ok('DELETE', `/api/videos/${v.id}`);
  assert.equal((await win.req('GET', `/api/videos/${c4}`)).status, 404);
  assert.equal((await win.req('GET', `/api/shares/${sh4.token}`)).status, 404);
});

// ---- phase 3: community feed -------------------------------------------------------------------------
const waitPost = async (c: Client, id: string, pred: (p: any) => boolean, what: string) => {
  let p: any;
  for (let i = 0; i < 120; i++) { p = (await c.ok('GET', `/api/posts/${id}`)).post; if (pred(p)) return p; await sleep(250); }
  throw new Error(`timeout waiting for ${what}; last status ${p?.status}`);
};
const getBytes = async (path: string, headers: Record<string, string> = {}) => { const r = await fetch(BASE + path, { headers }); return { status: r.status, text: r.status < 300 ? await r.text() : '' }; };

test('feed: a post serves only its own trimmed clip, and only while it is published', async () => {
  svc.mode = 'auto'; svc.clipMode = 'auto';
  const { c: author, username: authorName, me: authorMe } = await account('Maya', 'מאיה');
  const { c: viewer } = await account('Viewer');
  const { c: third } = await account('Third');
  const anon = new Client();
  const v = await author.toReport();
  const finding = v.d.report.data.findings[0];
  const start = Math.max(0, Math.floor(finding.evidence.start) - 1), end = start + 6;
  const body = { origin: 'analysis', videoId: v.id, start, end, findingIds: [finding.id], caption: 'עלייה לרשת', courtId: 'c_padeltime' };

  assert.equal((await anon.req('GET', '/api/feed')).status, 401, 'the feed is for members');
  assert.equal((await viewer.req('POST', '/api/posts', body)).status, 404, "someone else's analysis cannot be posted");
  assert.equal((await author.req('POST', '/api/posts', { ...body, end: start + 61 })).data.error, 'clip_too_long');
  assert.equal((await author.req('POST', '/api/posts', { ...body, end: start + 1 })).data.error, 'clip_too_short');
  assert.equal((await author.req('POST', '/api/posts', { ...body, courtId: 'c_nope' })).data.error, 'unknown_court');
  const far = v.d.report.data.findings.find((f: any) => f.evidence.start >= end || f.evidence.end <= start);
  if (far) assert.equal((await author.req('POST', '/api/posts', { ...body, findingIds: [far.id] })).data.error, 'finding_outside_clip');
  // a partner with a shared copy did not upload the footage and cannot publish from it
  const sh = await author.ok('POST', `/api/videos/${v.id}/shares`);
  const copyId = (await third.ok('POST', `/api/shares/${sh.token}/accept`)).videoId;
  await third.waitFor(copyId, (d) => d.video.status === 'ready', 'copy ready');
  assert.equal((await third.req('POST', '/api/posts', { ...body, videoId: copyId, findingIds: [] })).data.error, 'not_owner');

  // the media service is held: the post is "processing" and has nothing playable
  svc.clipMode = 'hold';
  const { id } = await author.ok('POST', '/api/posts', body);
  const spec = await waitClip((s) => s.clip_id === id);
  assert.equal((await author.ok('GET', `/api/posts/${id}`)).post.status, 'processing');
  assert.equal((await author.ok('GET', `/api/posts/${id}`)).post.clipUrl, null);
  assert.equal(spec.start, start);
  assert.equal(spec.end, end);
  // callbacks and uploads of another run are ignored
  assert.equal((await clipDone({ ...spec, token: 'stale-token' }, { ok: true, duration: 6 })).status, 200);
  assert.equal((await author.ok('GET', `/api/posts/${id}`)).post.status, 'processing');
  assert.notEqual((await putClip({ ...spec, upload_url: spec.upload_url.replace(spec.token, 'stale-token') }, 'clip.mp4', 'x')).status, 200);
  assert.equal((await fetch(spec.callback_url, { method: 'POST', body: '{"token":"x","ok":true}', headers: { 'x-mpc-signature': 't=1,v1=00' } })).status, 401);
  await deliverClip(spec);
  const draft = await waitPost(author, id, (p) => p.status === 'draft', 'draft');
  assert.equal(draft.duration, 6);
  assert.deepEqual(draft.findings.map((f: any) => f.type), [finding.type], 'only the selected finding is attached');
  assert.ok(draft.findings[0].start >= 0 && draft.findings[0].end <= 6, 'finding times are relative to the clip');
  assert.ok(!JSON.stringify(draft).includes(v.id), 'the post does not reveal which analysis it came from');

  // a draft is visible to its author only
  assert.equal((await viewer.req('GET', `/api/posts/${id}`)).status, 404);
  assert.ok(!(await viewer.ok('GET', '/api/feed')).posts.some((p: any) => p.id === id));
  const authorClip = await getBytes(draft.clipUrl);
  assert.equal(authorClip.status, 200);
  assert.match(authorClip.text, new RegExp(`^CLIP\\[${start}-${end}\\]`), 'the served object is the trimmed clip the service produced');
  assert.ok(authorClip.text.length < 200 && !authorClip.text.includes('x'.repeat(500)), 'not the full analysis video');
  assert.equal((await getBytes(draft.clipUrl.replace('/a/clip.mp4', '/clip.mp4'))).status, 403, 'the author preview URL cannot be turned into a public one');
  assert.equal((await getBytes(`/pm/${id}/clip.mp4`)).status, 403);

  // publishing needs the explicit permission confirmation
  assert.equal((await author.req('POST', `/api/posts/${id}/publish`, {})).data.error, 'rights_not_confirmed');
  assert.equal((await viewer.req('POST', `/api/posts/${id}/publish`, { confirmRights: true })).status, 404);
  await author.ok('POST', `/api/posts/${id}/publish`, { confirmRights: true });
  const seen = (await viewer.ok('GET', '/api/feed')).posts.find((p: any) => p.id === id);
  assert.ok(seen, 'published posts are in the feed');
  assert.equal(seen.author.name, 'מאיה');
  assert.equal(seen.court.name, 'Padel Time');
  assert.equal(seen.mine, false);
  assert.ok(!('origin' in seen && seen.origin) && !JSON.stringify(seen).includes(v.id) && !JSON.stringify(seen).includes(authorMe.id), "no source, analysis or author id for other members (a media link names only the viewer it was issued to)");
  const pub = await getBytes(seen.clipUrl, { range: 'bytes=0-3' });
  assert.equal(pub.status, 206);
  assert.equal(pub.text, 'CLIP');
  assert.equal((await getBytes(seen.posterUrl)).status, 200);
  assert.equal((await getBytes(seen.clipUrl.replace('clip.mp4', 'source'))).status, 403);
  assert.equal((await viewer.req('GET', `/api/videos/${v.id}`)).status, 404, 'the private analysis stays private');
  assert.equal((await viewer.req('GET', `/api/videos/${v.id}/media-urls?names=playback.mp4`)).status, 404);

  // likes
  assert.equal((await third.ok('PUT', `/api/posts/${id}/like`)).likes, 1);
  assert.equal((await third.ok('PUT', `/api/posts/${id}/like`)).likes, 1, 'liking twice counts once');
  assert.equal((await viewer.ok('PUT', `/api/posts/${id}/like`)).likes, 2);
  assert.equal((await third.ok('DELETE', `/api/posts/${id}/like`)).likes, 1);
  assert.equal((await third.ok('GET', `/api/posts/${id}`)).post.liked, false);
  assert.equal((await viewer.ok('GET', `/api/posts/${id}`)).post.liked, true);

  // comments, one level of replies, timestamped feedback
  const c1 = (await viewer.ok('POST', `/api/posts/${id}/comments`, { body: 'יפה מאוד' })).id;
  const r1 = (await third.ok('POST', `/api/posts/${id}/comments`, { body: 'מסכים', parentId: c1 })).id;
  assert.equal((await viewer.req('POST', `/api/posts/${id}/comments`, { body: 'x', parentId: r1 })).data.error, 'bad_parent');
  assert.equal((await viewer.req('POST', `/api/posts/${id}/comments`, { body: '   ' })).status, 400);
  assert.equal((await viewer.req('POST', `/api/posts/${id}/comments`, { body: 'late', kind: 'feedback', atS: 30 })).data.error, 'bad_timestamp');
  const fb = (await third.ok('POST', `/api/posts/${id}/comments`, { body: 'כאן השותף נשאר מאחור', kind: 'feedback', atS: 2.5 })).id;
  let cs = (await author.ok('GET', `/api/posts/${id}/comments?after=0`)).comments;
  assert.deepEqual(cs.map((c: any) => [c.kind, c.atS, c.parentId]), [['comment', null, null], ['comment', null, c1], ['feedback', 2.5, null]]);
  assert.equal((await anon.req('GET', `/api/posts/${id}/comments?after=0`)).status, 401);
  assert.equal((await third.req('DELETE', `/api/comments/${c1}`)).status, 403, "a member cannot delete someone else's comment");
  await third.ok('DELETE', `/api/comments/${r1}`);
  await author.ok('DELETE', `/api/comments/${c1}`); // the post owner can remove comments on their post
  cs = (await viewer.ok('GET', `/api/posts/${id}/comments?after=0`)).comments;
  assert.deepEqual(cs.map((c: any) => [c.deleted, c.body]), [[true, ''], [true, ''], [false, 'כאן השותף נשאר מאחור']]);
  assert.equal((await viewer.ok('GET', `/api/posts/${id}`)).post.comments, 1);

  // caption edit by the author only
  assert.equal((await viewer.req('PATCH', `/api/posts/${id}`, { caption: 'hijack' })).status, 404);
  assert.equal((await author.ok('PATCH', `/api/posts/${id}`, { caption: 'תיאור חדש' })).post.caption, 'תיאור חדש');

  // reporting: stored, and the reporter stops seeing the post in their feed
  await third.ok('POST', '/api/flags', { targetType: 'comment', targetId: fb, reason: 'abuse' });
  await third.ok('POST', '/api/flags', { targetType: 'post', targetId: id, reason: 'privacy', note: 'filmed without asking' });
  await third.ok('POST', '/api/flags', { targetType: 'post', targetId: id, reason: 'privacy' }); // repeat is a no-op
  assert.equal((await third.req('POST', '/api/flags', { targetType: 'post', targetId: 'p_missing', reason: 'spam' })).status, 404);
  assert.ok(!(await third.ok('GET', '/api/feed')).posts.some((p: any) => p.id === id));
  assert.ok((await viewer.ok('GET', '/api/feed')).posts.some((p: any) => p.id === id));

  // unpublishing cuts access at once, including URLs that were already handed out
  const before = (await viewer.ok('GET', `/api/posts/${id}`)).post;
  assert.equal((await viewer.req('POST', `/api/posts/${id}/unpublish`)).status, 404);
  await author.ok('POST', `/api/posts/${id}/unpublish`);
  assert.equal((await getBytes(before.clipUrl)).status, 404, 'a playback URL issued before unpublishing stops working');
  assert.equal((await getBytes(before.posterUrl)).status, 404);
  assert.equal((await viewer.req('GET', `/api/posts/${id}`)).status, 404);
  assert.equal((await viewer.req('GET', `/api/posts/${id}/comments?after=0`)).status, 404);
  assert.equal((await viewer.req('PUT', `/api/posts/${id}/like`)).status, 404);
  assert.ok(!(await viewer.ok('GET', '/api/feed')).posts.some((p: any) => p.id === id));
  const mineNow = (await author.ok('GET', '/api/posts/mine')).posts.find((p: any) => p.id === id);
  assert.equal(mineNow.status, 'unpublished');
  assert.equal((await getBytes(mineNow.clipUrl)).status, 200, 'the author can still preview it');
  const analysis = await author.detail(v.id);
  assert.ok(analysis.report.current && analysis.video.status === 'ready', 'the private analysis is preserved');
  const au = await author.ok('GET', `/api/videos/${v.id}/media-urls?names=playback.mp4`);
  assert.equal((await fetch(BASE + au.urls['playback.mp4'], { headers: { range: 'bytes=0-9' } })).status, 206);
  await author.ok('POST', `/api/posts/${id}/publish`, { confirmRights: true });
  assert.equal((await getBytes((await viewer.ok('GET', `/api/posts/${id}`)).post.clipUrl)).status, 200);

  // a failed cut is reported and can be retried
  svc.clipMode = 'fail';
  const bad = (await author.ok('POST', '/api/posts', { ...body, findingIds: [] })).id;
  assert.equal((await waitPost(author, bad, (p) => p.status === 'failed', 'failed post')).clipUrl, null);
  assert.equal((await author.req('POST', `/api/posts/${bad}/publish`, { confirmRights: true })).status, 409);
  svc.clipMode = 'auto';
  await author.ok('POST', `/api/posts/${bad}/retry`);
  await waitPost(author, bad, (p) => p.status === 'draft', 'draft after retry');
  await author.ok('DELETE', `/api/posts/${bad}`);
  assert.equal((await author.req('GET', `/api/posts/${bad}`)).status, 404);

  // direct upload to the feed: the full file is the source, the post keeps only the cut
  const file = randomBytes(9000);
  const up = await author.ok('POST', '/api/posts', { origin: 'upload', filename: 'rally.mov', size: file.length, contentType: 'video/quicktime', start: 3, end: 12, caption: '' });
  assert.equal((await viewer.req('PUT', `/api/posts/${up.id}/parts/1`, undefined, file)).status, 404);
  assert.equal((await author.req('POST', `/api/posts/${up.id}/complete`)).status, 409, 'cannot complete before the bytes arrive');
  await author.ok('PUT', `/api/posts/${up.id}/parts/1`, undefined, file);
  await author.ok('POST', `/api/posts/${up.id}/complete`);
  const upSpec = await waitClip((s) => s.clip_id === up.id);
  const d2 = await waitPost(author, up.id, (p) => p.status === 'draft', 'upload draft');
  assert.match((await getBytes(d2.clipUrl)).text, /^CLIP\[3-12\]/);
  assert.equal((await fetch(upSpec.source_url)).status, 200);
  await author.ok('POST', `/api/posts/${up.id}/publish`, { confirmRights: true });
  assert.equal((await fetch(upSpec.source_url)).status, 404, 'after publishing, the uploaded original is gone; only the clip remains');
  assert.equal((await author.req('POST', '/api/posts', { origin: 'upload', filename: 'big.mp4', size: 400 * 1024 * 1024, start: 0, end: 5 })).status, 413);
  assert.equal((await author.req('POST', '/api/posts', { origin: 'upload', filename: 'a.pdf', size: 10, contentType: 'application/pdf', start: 0, end: 5 })).status, 415);

  // pagination: newest first, no repeats, a cursor until the end
  for (let i = 0; i < 9; i++) {
    const p = (await author.ok('POST', '/api/posts', { ...body, findingIds: [], caption: `clip ${i}` })).id;
    await waitPost(author, p, (x) => x.status === 'draft', `draft ${i}`);
    await author.ok('POST', `/api/posts/${p}/publish`, { confirmRights: true });
  }
  const p1 = await viewer.ok('GET', `/api/feed?user=${authorName}`);
  assert.equal(p1.posts.length, 8);
  assert.ok(p1.next);
  const p2 = await viewer.ok('GET', `/api/feed?user=${authorName}&cursor=${p1.next}`);
  const ids = [...p1.posts, ...p2.posts].map((p: any) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 11);
  assert.equal(p2.next, null);
  assert.deepEqual([...p1.posts, ...p2.posts].map((p: any) => p.publishedAt), [...p1.posts, ...p2.posts].map((p: any) => p.publishedAt).sort((a, b) => b - a));

  // deleting the analysis leaves a published clip playable (it is a separate object); deleting the post removes it
  await author.ok('DELETE', `/api/videos/${v.id}`);
  const still = (await viewer.ok('GET', `/api/posts/${id}`)).post;
  assert.equal((await getBytes(still.clipUrl)).status, 200);
  await author.ok('DELETE', `/api/posts/${id}`);
  assert.equal((await getBytes(still.clipUrl)).status, 404);
  assert.equal((await viewer.req('GET', `/api/posts/${id}`)).status, 404);
  assert.equal(svc.badSignatures, 0);
});

// ---- phase 4: chat and game coordination ----------------------------------------------------------------
const convIn = async (c: Client, id: string) => (await c.ok('GET', '/api/chat')).conversations.find((x: any) => x.id === id);

test('time: game times are read as Israel time in summer and winter', () => {
  assert.equal(israelToUtc('2027-07-01T20:00'), Date.UTC(2027, 6, 1, 17, 0));
  assert.equal(israelToUtc('2027-01-15T20:00'), Date.UTC(2027, 0, 15, 18, 0));
  assert.equal(utcToIsrael(Date.UTC(2027, 6, 1, 17, 0)), '2027-07-01T20:00');
  assert.equal(israelToUtc('2027-02-30T20:00'), null);
  assert.equal(israelToUtc('tomorrow'), null);
});

test('chat: only participants can read or write; first contact is a request', async () => {
  svc.mode = 'auto'; svc.clipMode = 'auto';
  const { c: a, username: an } = await account('Chata', 'עומר');
  const { c: b, username: bn } = await account('Chatb', 'דנה');
  const { c: x, username: xn } = await account('Chatc', 'יואב');
  const anon = new Client();
  for (const path of ['/api/chat', '/api/chat/unread', '/api/blocks']) assert.equal((await anon.req('GET', path)).status, 401);
  assert.equal((await a.req('POST', '/api/chat/direct', { username: an, body: 'hi' })).status, 400);
  assert.equal((await a.req('POST', '/api/chat/direct', { username: 'nobody_here_x', body: 'hi' })).status, 404);

  // message request
  const t = (await a.ok('POST', '/api/chat/direct', { username: bn, body: 'היי, משחקים ביום חמישי?' })).id;
  assert.equal((await a.ok('POST', '/api/chat/direct', { username: bn })).id, t, 'a pair has one conversation');
  assert.equal((await b.ok('POST', '/api/chat/direct', { username: an.toUpperCase() })).id, t);
  // (b opening the conversation from their side accepted it; start a second pair to check a pending request)
  const t2 = (await a.ok('POST', '/api/chat/direct', { username: xn, body: 'first' })).id;
  assert.deepEqual(await b.ok('GET', '/api/chat/unread'), { unread: 1, requests: 0 });
  assert.deepEqual(await x.ok('GET', '/api/chat/unread'), { unread: 0, requests: 1 });
  const req = await convIn(x, t2);
  assert.equal(req.state, 'requested');
  assert.equal(req.unread, 0);
  assert.equal((await x.ok('GET', `/api/chat/${t2}/messages`)).messages[0].body, 'first', 'the recipient can read a request to decide');
  assert.equal((await x.req('POST', `/api/chat/${t2}/messages`, { body: 'reply without accepting' })).status, 404);
  await a.ok('POST', `/api/chat/${t2}/messages`, { body: 'second' });
  await a.ok('POST', `/api/chat/${t2}/messages`, { body: 'third' });
  assert.equal((await a.req('POST', `/api/chat/${t2}/messages`, { body: 'fourth' })).data.error, 'request_pending');
  await x.ok('POST', `/api/chat/${t2}/decline`);
  assert.equal((await x.req('GET', `/api/chat/${t2}/messages`)).status, 404);
  assert.equal(await convIn(x, t2), undefined);
  assert.equal((await a.req('POST', `/api/chat/${t2}/messages`, { body: 'again' })).data.error, 'cannot_message');
  assert.deepEqual(await x.ok('GET', '/api/chat/unread'), { unread: 0, requests: 0 });

  // someone who is not in the conversation gets nothing from any endpoint
  for (const [m, p, body] of [['GET', ''], ['GET', '/messages'], ['POST', '/messages', { body: 'x' }], ['POST', '/read', { upTo: 99 }], ['POST', '/accept'], ['POST', '/decline'],
    ['POST', '/games', { courtId: 'c_padeltime', startsAt: '2027-07-01T20:00', capacity: 4 }], ['POST', '/leave'], ['POST', '/members', { usernames: [xn] }], ['PATCH', '', { title: 'x' }], ['DELETE', `/members/${an}`]] as const) {
    assert.equal((await x.req(m, `/api/chat/${t}${p}`, body)).status, 404, `${m} ${p} for a non-participant`);
    assert.equal((await anon.req(m, `/api/chat/${t}${p}`, body)).status, 401);
  }
  assert.equal((await x.req('GET', '/api/chat/t_doesnotexist/messages')).status, 404);

  // unread and read
  await b.ok('POST', `/api/chat/${t}/messages`, { body: 'כן, ב-20:00' });
  assert.equal((await convIn(a, t)).unread, 1);
  assert.equal((await convIn(a, t)).last.body, 'כן, ב-20:00');
  const msgs = (await a.ok('GET', `/api/chat/${t}/messages`)).messages;
  assert.deepEqual(msgs.map((k: any) => [k.mine, k.body]), [[true, 'היי, משחקים ביום חמישי?'], [false, 'כן, ב-20:00']]);
  await a.ok('POST', `/api/chat/${t}/read`, { upTo: msgs[1].id });
  assert.deepEqual(await a.ok('GET', '/api/chat/unread'), { unread: 0, requests: 0 });
  assert.equal((await a.ok('GET', `/api/chat/${t}/messages?after=${msgs[1].id}`)).messages.length, 0);
  assert.equal((await a.req('POST', `/api/chat/${t}/messages`, { body: '   ' })).status, 400);
  assert.equal((await a.req('POST', `/api/chat/${t}/messages`, { body: 'y'.repeat(2001) })).status, 400);

  // reports: only for a message the reporter can read
  assert.equal((await x.req('POST', '/api/reports', { targetType: 'message', targetId: String(msgs[0].id), reason: 'abuse' })).status, 404);
  assert.equal((await b.req('POST', '/api/reports', { targetType: 'message', targetId: String(msgs[0].id), reason: 'abuse' })).status, 201);
  assert.equal((await b.req('POST', '/api/reports', { targetType: 'user', targetId: an, reason: 'spam' })).status, 201);

  // blocking
  await b.ok('POST', '/api/blocks', { username: an });
  assert.deepEqual((await b.ok('GET', '/api/blocks')).blocked.map((u: any) => u.username), [an]);
  assert.equal((await a.req('POST', `/api/chat/${t}/messages`, { body: 'hello?' })).data.error, 'cannot_message');
  assert.equal((await a.req('POST', '/api/chat/direct', { username: bn, body: 'hello?' })).data.error, 'cannot_message');
  assert.equal(await convIn(b, t), undefined, 'a conversation with a blocked member is hidden');
  assert.equal((await b.ok('GET', '/api/chat/unread')).unread, 0);
  await b.ok('DELETE', `/api/blocks/${an}`);
  await a.ok('POST', `/api/chat/${t}/messages`, { body: 'back' });
  assert.equal((await convIn(b, t)).unread, 1);
});

test('chat: groups, invitations, membership, shared posts and game capacity', async () => {
  svc.mode = 'auto'; svc.clipMode = 'auto';
  const { c: a } = await account('Grpa', 'עומר');
  const { c: b, username: bn } = await account('Grpb', 'דנה');
  const { c: x, username: xn } = await account('Grpc', 'יואב');
  const { c: out } = await account('Grpd', 'אורח');
  const g = (await a.ok('POST', '/api/chat/groups', { title: 'חמישי בערב', usernames: [bn, xn, 'nobody_here_x'] }));
  assert.deepEqual(g.skipped, ['nobody_here_x']);
  const t = g.id;

  // an invitation shows who invited and nothing of the conversation
  const inv = await convIn(x, t);
  assert.deepEqual([inv.state, inv.inviter, inv.last, inv.unread], ['invited', 'עומר', null, 0]);
  assert.equal((await x.req('GET', `/api/chat/${t}/messages`)).status, 404);
  assert.equal((await x.req('POST', `/api/chat/${t}/messages`, { body: 'x' })).status, 404);
  assert.deepEqual((await x.ok('GET', `/api/chat/${t}`)).members, []);
  await b.ok('POST', `/api/chat/${t}/accept`);
  await x.ok('POST', `/api/chat/${t}/decline`);
  assert.equal((await x.req('GET', `/api/chat/${t}`)).status, 404);
  assert.equal((await x.req('POST', `/api/chat/${t}/accept`)).status, 404, 'a declined invitation cannot be accepted later');

  // membership controls belong to the owner
  assert.equal((await b.req('POST', `/api/chat/${t}/members`, { usernames: [xn] })).data.error, 'not_owner');
  assert.equal((await b.req('PATCH', `/api/chat/${t}`, { title: 'mine now' })).data.error, 'not_owner');
  assert.equal((await b.req('DELETE', `/api/chat/${t}/members/${xn}`)).data.error, 'not_owner');
  await a.ok('POST', `/api/chat/${t}/members`, { usernames: [xn] });
  await x.ok('POST', `/api/chat/${t}/accept`);
  assert.equal((await a.ok('PATCH', `/api/chat/${t}`, { title: 'חמישי 20:00' })).title, 'חמישי 20:00');
  const info = await b.ok('GET', `/api/chat/${t}`);
  assert.equal(info.membersCount, 3);
  assert.deepEqual(info.members.map((u: any) => u.role).sort(), ['member', 'member', 'owner']);
  assert.ok(!JSON.stringify(info).includes('u_'), 'no internal user ids');

  // pagination by id cursor
  for (let i = 0; i < 12; i++) for (const c of [a, b, x]) await c.ok('POST', `/api/chat/${t}/messages`, { body: `m${i}` });
  const p1 = await a.ok('GET', `/api/chat/${t}/messages`);
  assert.equal(p1.messages.length, 30);
  assert.equal(p1.more, true);
  const p2 = await a.ok('GET', `/api/chat/${t}/messages?before=${p1.messages[0].id}`);
  assert.ok(p2.messages.length >= 6 && p2.more === false);
  assert.ok(p2.messages.at(-1).id < p1.messages[0].id);
  const all = [...p2.messages, ...p1.messages].map((k: any) => k.id);
  assert.deepEqual(all, [...all].sort((m, n) => m - n));
  assert.equal(new Set(all).size, all.length);
  assert.equal((await b.ok('GET', '/api/chat/unread')).unread, 1, 'writing in a conversation marks what came before as read');
  assert.equal((await a.ok('GET', '/api/chat/unread')).unread, 2);
  await b.ok('POST', `/api/chat/${t}/read`, { upTo: 1e12 });
  assert.equal((await b.ok('GET', '/api/chat/unread')).unread, 0);

  // a shared post follows the post's own permissions
  const file = randomBytes(6000);
  const up = await a.ok('POST', '/api/posts', { origin: 'upload', filename: 'r.mp4', size: file.length, contentType: 'video/mp4', start: 0, end: 5, caption: 'ווליי' });
  await a.ok('PUT', `/api/posts/${up.id}/parts/1`, undefined, file);
  await a.ok('POST', `/api/posts/${up.id}/complete`);
  await waitPost(a, up.id, (p) => p.status === 'draft', 'draft');
  assert.equal((await a.req('POST', `/api/chat/${t}/messages`, { postId: up.id })).data.error, 'post_not_found', 'a draft cannot be shared');
  await a.ok('POST', `/api/posts/${up.id}/publish`, { confirmRights: true });
  assert.equal((await out.req('POST', `/api/chat/${t}/messages`, { postId: up.id })).status, 404);
  const sm = (await a.ok('POST', `/api/chat/${t}/messages`, { postId: up.id, body: 'תראו את זה' })).id;
  const shared = (await b.ok('GET', `/api/chat/${t}/messages?after=${sm - 1}`)).messages[0];
  assert.deepEqual([shared.kind, shared.post.id, shared.post.caption, shared.post.author], ['post', up.id, 'ווליי', 'עומר']);
  assert.equal((await fetch(BASE + shared.post.posterUrl)).status, 200);
  await a.ok('POST', `/api/posts/${up.id}/unpublish`);
  const gone = (await b.ok('GET', `/api/chat/${t}/messages?after=${sm - 1}`)).messages[0];
  assert.deepEqual(gone.post, { unavailable: true }, 'unpublishing also withdraws the post from chats');
  assert.equal((await fetch(BASE + shared.post.posterUrl)).status, 404);
  assert.equal((await b.req('GET', `/api/posts/${up.id}`)).status, 404);

  // קובעים משחק
  const game = { courtId: 'c_padeltime', startsAt: '2027-07-01T20:00', capacity: 2, note: 'מביאים כדורים' };
  assert.equal((await out.req('POST', `/api/chat/${t}/games`, game)).status, 404);
  assert.equal((await a.req('POST', `/api/chat/${t}/games`, { ...game, startsAt: '2020-01-01T10:00' })).data.error, 'bad_time');
  assert.equal((await a.req('POST', `/api/chat/${t}/games`, { ...game, courtId: 'c_nope' })).data.error, 'unknown_court');
  assert.equal((await a.req('POST', `/api/chat/${t}/games`, { ...game, capacity: 1 })).status, 400);
  const gm = (await a.ok('POST', `/api/chat/${t}/games`, game)).game;
  assert.equal(gm.startsAt, Date.UTC(2027, 6, 1, 17, 0), '20:00 in Israel in July is 17:00 UTC');
  assert.deepEqual([gm.left, gm.joined, gm.isOrganizer, gm.players.length, gm.court.name], [1, true, true, 1, 'Padel Time']);
  assert.equal((await out.req('POST', `/api/games/${gm.id}/join`)).status, 404, 'only chat members can join');
  // two members confirm at the same moment for the last place: exactly one gets it, every time
  for (let round = 0; round < 6; round++) {
    const res = await Promise.all([b.req('POST', `/api/games/${gm.id}/join`), x.req('POST', `/api/games/${gm.id}/join`)]);
    assert.deepEqual(res.map((r) => r.status).sort(), [200, 409], `round ${round}`);
    assert.equal(res.find((r) => r.status === 409)!.data.error, 'game_full');
    const winner = res[0].status === 200 ? b : x;
    const view = (await a.ok('GET', `/api/chat/${t}/messages?after=999999999&gsince=0`)).games.find((k: any) => k.id === gm.id);
    assert.deepEqual([view.players.length, view.left], [2, 0]);
    assert.equal((await winner.ok('POST', `/api/games/${gm.id}/join`)).game.players.length, 2, 'confirming twice keeps one place');
    assert.equal((await winner.ok('POST', `/api/games/${gm.id}/leave`)).game.left, 1);
  }
  // organizer controls
  assert.equal((await b.req('PATCH', `/api/games/${gm.id}`, { ...game, capacity: 4 })).data.error, 'not_organizer');
  assert.equal((await b.req('POST', `/api/games/${gm.id}/cancel`)).data.error, 'not_organizer');
  const ed = (await a.ok('PATCH', `/api/games/${gm.id}`, { ...game, capacity: 3, startsAt: '2027-01-15T21:30' })).game;
  assert.deepEqual([ed.capacity, ed.left, ed.startsAt], [3, 2, Date.UTC(2027, 0, 15, 19, 30)]);
  await b.ok('POST', `/api/games/${gm.id}/join`);
  await x.ok('POST', `/api/games/${gm.id}/join`);
  assert.equal((await a.req('PATCH', `/api/games/${gm.id}`, { ...game, capacity: 2 })).data.error, 'capacity_below_players');
  // removing a member ends their access and frees their place
  await a.ok('DELETE', `/api/chat/${t}/members/${xn}`);
  for (const [m, p] of [['GET', `/api/chat/${t}/messages`], ['GET', `/api/chat/${t}`], ['POST', `/api/games/${gm.id}/join`], ['POST', `/api/games/${gm.id}/leave`]] as const) assert.equal((await x.req(m, p)).status, 404, `${p} after removal`);
  assert.equal(await convIn(x, t), undefined);
  const after = (await b.ok('GET', `/api/chat/${t}/messages?after=999999999&gsince=0`)).games.find((k: any) => k.id === gm.id);
  assert.deepEqual([after.players.length, after.left], [2, 1]);
  // leaving: the place is freed, the group keeps an owner
  await a.ok('POST', `/api/games/${gm.id}/cancel`);
  assert.equal((await b.req('POST', `/api/games/${gm.id}/join`)).data.error, 'game_cancelled');
  assert.equal((await a.req('PATCH', `/api/games/${gm.id}`, game)).data.error, 'game_cancelled');
  await a.ok('POST', `/api/chat/${t}/leave`);
  assert.equal((await a.req('GET', `/api/chat/${t}/messages`)).status, 404);
  assert.equal((await b.ok('GET', `/api/chat/${t}`)).role, 'owner');
});

// ---- followers, private profiles, blocking, avatars, devices, account deletion ---------------------------
// Three separate accounts in each test. Media is fetched without a cookie on purpose: the link itself must stop working.

async function publishUpload(c: Client, caption: string) {
  svc.clipMode = 'auto';
  const file = randomBytes(6000);
  const up = await c.ok('POST', '/api/posts', { origin: 'upload', filename: 'r.mp4', size: file.length, contentType: 'video/mp4', start: 0, end: 5, caption });
  await c.ok('PUT', `/api/posts/${up.id}/parts/1`, undefined, file);
  await c.ok('POST', `/api/posts/${up.id}/complete`);
  await waitPost(c, up.id, (p) => p.status === 'draft', 'draft');
  await c.ok('POST', `/api/posts/${up.id}/publish`, { confirmRights: true });
  return up.id as string;
}
const inFeed = async (c: Client, id: string, user?: string) => (await c.ok('GET', `/api/feed${user ? `?user=${user}` : ''}`)).posts.some((p: any) => p.id === id);
const links = async (c: Client, id: string) => { const p = (await c.ok('GET', `/api/posts/${id}`)).post; return { clip: p.clipUrl as string, poster: p.posterUrl as string }; };
const dead = async (l: { clip: string; poster: string }, why: string) => {
  assert.equal((await getBytes(l.clip)).status, 404, `clip: ${why}`);
  assert.equal((await getBytes(l.clip, { range: 'bytes=0-3' })).status, 404, `clip range request: ${why}`);
  assert.equal((await getBytes(l.poster)).status, 404, `poster: ${why}`);
};
const alive = async (l: { clip: string; poster: string }, why: string) => {
  assert.equal((await getBytes(l.clip, { range: 'bytes=0-3' })).status, 206, `clip: ${why}`);
  assert.equal((await getBytes(l.poster)).status, 200, `poster: ${why}`);
};
const direct = async (from: Client, to: string, body: string) => (await from.ok('POST', '/api/chat/direct', { username: to, body })).id as string;

test('social: a private profile opens to approved followers only, and removing a follower kills links already issued', async () => {
  const { c: owner, username: ownerName } = await account('Priv', 'יואב');
  const { c: fan, username: fanName } = await account('Fan', 'נועה');
  const { c: other, username: otherName } = await account('Other', 'דנה');
  const post = await publishUpload(owner, 'בנדחה מהזכוכית');
  const analysis = await owner.upload();

  // public: every signed-in member sees it, and following needs no approval
  assert.ok((await inFeed(fan, post)) && (await inFeed(other, post)));
  assert.equal((await fan.ok('PUT', `/api/users/${ownerName}/follow`)).following, 'active');
  assert.equal((await owner.req('PUT', `/api/users/${ownerName}/follow`)).data.error, 'cannot_follow_self');
  const fanLinks = await links(fan, post), otherLinks = await links(other, post);
  await alive(fanLinks, 'a follower of a public profile'); await alive(otherLinks, 'any member, public profile');
  assert.notEqual(fanLinks.clip.split('?')[0], otherLinks.clip.split('?')[0], 'each viewer gets a link of their own');

  // the profile becomes private: the follower keeps access, the stranger loses it everywhere at once
  assert.equal((await owner.ok('PUT', '/api/privacy', { isPrivate: true })).isPrivate, true);
  assert.equal((await owner.ok('GET', '/api/me')).isPrivate, true);
  await alive(fanLinks, 'approved follower of a private profile');
  assert.ok(await inFeed(fan, post));
  await dead(otherLinks, 'a link issued while public, opened by a stranger after the profile became private');
  assert.equal(await inFeed(other, post), false);
  assert.equal(await inFeed(other, post, ownerName), false, 'not through the profile feed either');
  assert.equal((await other.req('GET', `/api/posts/${post}`)).status, 404, 'the direct post address');
  assert.equal((await other.req('GET', `/api/posts/${post}/comments`)).status, 404);
  assert.equal((await other.req('PUT', `/api/posts/${post}/like`)).status, 404);
  assert.equal((await other.req('POST', `/api/posts/${post}/comments`, { kind: 'comment', body: 'x', atS: null, parentId: null })).status, 404);
  const restricted = await other.ok('GET', `/api/users/${ownerName}`);
  assert.deepEqual([restricted.restricted, restricted.canSeePosts, restricted.isPrivate, restricted.following], [true, false, true, 'none']);
  assert.deepEqual([restricted.city, restricted.age, restricted.level, restricted.courts, restricted.videoCount], [null, null, null, null, null], 'a restricted profile carries no details');
  assert.equal(restricted.displayName, 'יואב');
  assert.equal((await other.req('GET', `/api/users/${ownerName}/followers`)).data.error, 'private_profile');
  assert.equal((await fan.ok('GET', `/api/users/${ownerName}/followers`)).users.map((u: any) => u.username).join(), fanName);

  // a request waits; asking again does not approve it; the owner sees it and approves
  assert.equal((await other.ok('PUT', `/api/users/${ownerName}/follow`)).following, 'pending');
  assert.equal((await other.ok('PUT', `/api/users/${ownerName}/follow`)).following, 'pending');
  assert.equal((await other.req('GET', `/api/posts/${post}`)).status, 404, 'a pending request opens nothing');
  await dead(otherLinks, 'pending request');
  assert.equal((await owner.ok('GET', '/api/me')).social.requests, 1);
  assert.deepEqual((await owner.ok('GET', '/api/follows/requests')).requests.map((r: any) => r.username), [otherName]);
  assert.equal((await fan.req('POST', `/api/follows/requests/${otherName}/accept`)).status, 404, 'only the person asked can approve');
  await owner.ok('POST', `/api/follows/requests/${otherName}/accept`);
  assert.equal((await other.ok('GET', `/api/users/${ownerName}`)).canSeePosts, true);
  assert.ok((await inFeed(other, post)) && (await inFeed(other, post, ownerName)), 'the newly accessible post');
  await alive(await links(other, post), 'after approval');
  assert.equal((await owner.ok('GET', '/api/me')).social.followers, 2);

  // following opens posts only: the owner's private analysis stays private
  assert.equal((await fan.req('GET', `/api/videos/${analysis.id}`)).status, 404);
  assert.equal((await fan.req('GET', `/api/videos/${analysis.id}/media-urls`)).status, 404);

  // a restricted post cannot be exposed through chat: the receiver's own right is checked when they read
  const { c: outsider, username: outsiderName } = await account('Outsider');
  const conv = await direct(fan, outsiderName, 'היי');
  await outsider.ok('POST', `/api/chat/${conv}/accept`);
  assert.equal((await outsider.req('POST', `/api/chat/${conv}/messages`, { postId: post })).status, 404, 'somebody who cannot see a post cannot share it');
  const sm = (await fan.ok('POST', `/api/chat/${conv}/messages`, { postId: post, body: 'תראה' })).id;
  const got = (await outsider.ok('GET', `/api/chat/${conv}/messages?after=${sm - 1}`)).messages[0];
  assert.deepEqual(got.post, { unavailable: true });
  assert.ok(!JSON.stringify(got).includes('בנדחה') && !JSON.stringify(got).includes('/pm/') && !JSON.stringify(got).includes('יואב'), 'no caption, poster or author in the preview');
  assert.equal((await fan.ok('GET', `/api/chat/${conv}/messages?after=${sm - 1}`)).messages[0].post.caption, 'בנדחה מהזכוכית', 'the sender still sees it');

  // removing a follower: from the next request on they are a stranger, including for links they already hold
  const fanBefore = await links(fan, post);
  await owner.ok('DELETE', `/api/followers/${fanName}`);
  await dead(fanBefore, 'a link issued before the follower was removed');
  await dead(fanLinks, 'an older link of the removed follower');
  assert.equal((await fan.req('GET', `/api/posts/${post}`)).status, 404);
  assert.equal(await inFeed(fan, post), false);
  assert.equal((await fan.ok('GET', `/api/users/${ownerName}`)).following, 'none');
  assert.deepEqual((await fan.ok('GET', `/api/chat/${conv}/messages?after=${sm - 1}`)).messages[0].post, { unavailable: true }, 'their own earlier share is withdrawn for them too');

  // a declined request leaves nothing; unfollowing closes access; going public approves whoever is waiting
  assert.equal((await fan.ok('PUT', `/api/users/${ownerName}/follow`)).following, 'pending');
  await owner.ok('POST', `/api/follows/requests/${fanName}/decline`);
  assert.equal((await fan.ok('GET', `/api/users/${ownerName}`)).following, 'none');
  const otherNow = await links(other, post);
  assert.equal((await other.ok('DELETE', `/api/users/${ownerName}/follow`)).following, 'none');
  await dead(otherNow, 'after unfollowing a private profile');
  assert.equal((await fan.ok('PUT', `/api/users/${ownerName}/follow`)).following, 'pending');
  await owner.ok('PUT', '/api/privacy', { isPrivate: false });
  assert.equal((await fan.ok('GET', `/api/users/${ownerName}`)).following, 'active');
  await alive(fanLinks, 'the profile is public again');
});

test('social: blocking removes follows and cuts the feed, direct addresses, old links, avatars and chat previews', async () => {
  const { c: a, username: aName } = await account('BlockA', 'מאיה');
  const { c: b, username: bName } = await account('BlockB', 'עידו');
  const { c: third, username: thirdName } = await account('BlockC', 'רון');
  const post = await publishUpload(a, 'סמאש מהפינה');
  const bPost = await publishUpload(b, 'לוב עמוק');
  await b.ok('PUT', `/api/users/${aName}/follow`);
  await a.ok('PUT', `/api/users/${bName}/follow`);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(300)]);
  const av = (await a.ok('PUT', '/api/profile/avatar', undefined, png)).avatarUrl as string;
  const avatarAs = async (c: Client) => (await fetch(BASE + av, { headers: { cookie: c.cookie } })).status;
  assert.equal(await avatarAs(b), 200);

  // a third member shared the post with b before the block
  const conv = await direct(third, bName, 'ראית?');
  await b.ok('POST', `/api/chat/${conv}/accept`);
  const sm = (await third.ok('POST', `/api/chat/${conv}/messages`, { postId: post })).id;
  const before = (await b.ok('GET', `/api/chat/${conv}/messages?after=${sm - 1}`)).messages[0];
  assert.equal(before.post.caption, 'סמאש מהפינה');
  assert.equal((await getBytes(before.post.posterUrl)).status, 200);
  const bLinks = await links(b, post), aLinks = await links(a, bPost);
  await alive(bLinks, 'before the block');

  await a.ok('POST', '/api/blocks', { username: bName });
  // the blocked member, everywhere
  await dead(bLinks, 'a link issued before the block');
  assert.equal((await getBytes(before.post.posterUrl)).status, 404, 'the poster link from the chat preview');
  assert.deepEqual((await b.ok('GET', `/api/chat/${conv}/messages?after=${sm - 1}`)).messages[0].post, { unavailable: true });
  assert.equal(await inFeed(b, post), false);
  assert.equal(await inFeed(b, post, aName), false);
  assert.equal((await b.req('GET', `/api/posts/${post}`)).status, 404);
  assert.equal((await b.req('GET', `/api/users/${aName}`)).status, 404, 'the profile does not exist for them');
  assert.equal((await b.req('PUT', `/api/users/${aName}/follow`)).status, 404);
  assert.equal((await b.req('GET', `/api/users/${aName}/followers`)).status, 404);
  assert.equal(await avatarAs(b), 404);
  assert.equal((await b.req('POST', `/api/chat/${conv}/messages`, { postId: post })).status, 404);
  // and the other direction: the blocker does not get the blocked member's posts either
  await dead(aLinks, "the blocker's old link to the blocked member's post");
  assert.equal(await inFeed(a, bPost), false);
  assert.equal((await a.req('GET', `/api/posts/${bPost}`)).status, 404);
  const seenByA = await a.ok('GET', `/api/users/${bName}`);
  assert.deepEqual([seenByA.blockedByMe, seenByA.canSeePosts, seenByA.following, seenByA.followsMe], [true, false, 'none', false], 'both follows are gone');
  assert.ok(!(await third.ok('GET', `/api/users/${aName}/followers`)).users.some((u: any) => u.username === bName));
  // somebody not involved is unaffected
  await alive(await links(third, post), 'a third member');
  assert.deepEqual((await a.ok('GET', '/api/blocks')).blocked.map((u: any) => u.username), [bName]);

  // unblocking does not bring the follows back, but a public profile is visible again
  await a.ok('DELETE', `/api/blocks/${bName}`);
  assert.deepEqual((await a.ok('GET', '/api/blocks')).blocked, []);
  const after = await b.ok('GET', `/api/users/${aName}`);
  assert.deepEqual([after.following, after.followsMe, after.canSeePosts], ['none', false, true]);
  await alive(bLinks, 'unblocked, public profile');
  void thirdName;
});

test('social: avatars, connected devices, and link previews that never carry private content', async () => {
  const { c: a, username: aName, email } = await account('Dev', 'שירה');
  const { c: viewer } = await account('DevViewer');
  const post = await publishUpload(a, 'כיתוב פרטי מאוד');
  await a.ok('PUT', '/api/privacy', { isPrivate: true });

  // avatar: the bytes decide the type, not the header; size is capped; members only
  assert.equal((await a.req('PUT', '/api/profile/avatar', undefined, Buffer.from('<svg onload=alert(1)>'))).data.error, 'unsupported_type');
  assert.equal((await a.req('PUT', '/api/profile/avatar', undefined, Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), randomBytes(700 * 1024)]))).data.error, 'avatar_too_large');
  const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(200)]);
  const av = (await a.ok('PUT', '/api/profile/avatar', undefined, jpg)).avatarUrl as string;
  const got = await fetch(BASE + av, { headers: { cookie: viewer.cookie } });
  assert.deepEqual([got.status, got.headers.get('content-type')], [200, 'image/jpeg']);
  assert.equal((await fetch(BASE + av)).status, 401, 'no avatar without signing in');
  assert.equal((await viewer.ok('GET', `/api/users/${aName}`)).avatarUrl, av, 'a private profile still shows its picture and name');
  assert.equal((await a.ok('DELETE', '/api/profile/avatar')).avatarUrl, null);
  assert.equal((await fetch(BASE + av, { headers: { cookie: viewer.cookie } })).status, 404);

  // link previews: the same generic card for a private post, a public post and a post that does not exist
  const page = async (path: string) => { const r = await fetch(BASE + path, { redirect: 'manual' }); return { status: r.status, html: await r.text() }; };
  const priv = await page(`/p/${post}`), none = await page('/p/p_doesnotexist1'), prof = await page(`/u/${aName}`);
  assert.equal(priv.status, 200);
  assert.match(priv.html, /og:title" content="VolleyAlley"/);
  assert.equal(priv.html.replaceAll(post, 'X'), none.html.replaceAll('p_doesnotexist1', 'X'), 'the page does not even tell whether the post exists');
  for (const h of [priv.html, prof.html]) {
    assert.ok(!h.includes('כיתוב') && !h.includes('שירה') && !h.includes('/pm/') && !h.includes('/api/avatars') && !h.includes('clip.mp4') && !h.includes('poster'), 'no caption, name, picture or media address');
  }
  assert.ok(!priv.html.includes(aName), 'a post preview does not name its author');

  // connected devices: a second sign-in is listed and can be ended from the first
  const phone = new Client();
  await phone.ok('POST', '/api/auth/login', { email, password: PW });
  const list = (await a.ok('GET', '/api/sessions')).sessions;
  assert.equal(list.length, 2);
  assert.equal(list.filter((s: any) => s.current).length, 1);
  assert.ok(!JSON.stringify(list).match(/[0-9a-f]{40}/), 'no token hashes leave the server');
  const otherId = list.find((s: any) => !s.current).id;
  assert.equal((await viewer.req('DELETE', `/api/sessions/${otherId}`)).status, 200, "somebody else's request changes nothing");
  assert.equal((await phone.req('GET', '/api/feed')).status, 200);
  await a.ok('DELETE', `/api/sessions/${list.find((s: any) => s.current).id}`);
  assert.equal((await a.req('GET', '/api/feed')).status, 200, 'the device in use is not ended from this list');
  await a.ok('DELETE', `/api/sessions/${otherId}`);
  assert.equal((await phone.req('GET', '/api/feed')).status, 401);

  // a media link dies with the last session of the member it was issued to
  await a.ok('PUT', '/api/privacy', { isPrivate: false });
  const l = await links(viewer, post);
  await alive(l, 'signed in');
  await viewer.ok('POST', '/api/auth/logout');
  await dead(l, 'the viewer signed out everywhere');
});

test('social: deleting an account removes the profile, posts and media, and keeps messages under a deleted user', async () => {
  const { c: gone, username: goneName, email, me } = await account('Leaver', 'אורי');
  const { c: friend, username: friendName } = await account('Friend', 'תמר');
  const { c: third, username: thirdName } = await account('Bystander', 'גיל');
  assert.equal((await gone.ok('GET', '/api/account/deletion')).enabled, true, 'enabled in the local and test configuration only');
  const post = await publishUpload(gone, 'נקודה ארוכה');
  const friendPost = await publishUpload(friend, 'ויבורה');
  const analysis = await gone.upload();
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), randomBytes(100)]);
  const av = (await gone.ok('PUT', '/api/profile/avatar', undefined, png)).avatarUrl as string;
  await gone.ok('PUT', `/api/users/${friendName}/follow`);
  await friend.ok('PUT', `/api/users/${goneName}/follow`);
  await gone.ok('PUT', `/api/posts/${friendPost}/like`);
  const cid = (await gone.ok('POST', `/api/posts/${friendPost}/comments`, { kind: 'comment', body: 'יפה מאוד', atS: null, parentId: null })).id;
  const conv = await direct(gone, friendName, 'נשחק ביום שישי?');
  await friend.ok('POST', `/api/chat/${conv}/accept`);
  await friend.ok('POST', `/api/chat/${conv}/messages`, { body: 'כן' });
  const group = (await gone.ok('POST', '/api/chat/groups', { title: 'רביעייה', usernames: [friendName, thirdName] })).id;
  await friend.ok('POST', `/api/chat/${group}/accept`);
  await gone.ok('POST', `/api/chat/${group}/messages`, { body: 'מי מביא כדורים?' });
  const friendLinks = await links(friend, post);
  await alive(friendLinks, 'before deletion');
  const posts0 = (await gone.ok('GET', '/api/account/deletion'));
  assert.deepEqual([posts0.posts, posts0.videos], [1, 1], 'the confirmation screen can say what will go');

  // re-authentication and explicit confirmation
  assert.equal((await gone.req('POST', '/api/account/delete', { password: 'wrong password', confirmUsername: goneName })).status, 401);
  assert.equal((await gone.req('POST', '/api/account/delete', { password: PW, confirmUsername: friendName })).data.error, 'confirmation_mismatch');
  assert.equal((await friend.req('POST', '/api/account/delete', { password: PW, confirmUsername: goneName })).data.error, 'confirmation_mismatch', 'nobody deletes somebody else');
  assert.equal((await gone.req('POST', '/api/account/delete', { password: PW })).status, 400);
  assert.ok(await inFeed(friend, post), 'nothing was removed by the failed attempts');
  assert.equal((await gone.ok('POST', '/api/account/delete', { password: PW, confirmUsername: goneName })).deleted, true);

  // the account is gone
  assert.equal((await gone.req('GET', '/api/feed')).status, 401);
  assert.equal((await new Client().req('POST', '/api/auth/login', { email, password: PW })).status, 401);
  assert.equal((await friend.req('GET', `/api/users/${goneName}`)).status, 404);
  assert.equal((await fetch(BASE + av, { headers: { cookie: friend.cookie } })).status, 404);
  // posts and media
  assert.equal(await inFeed(friend, post), false);
  assert.equal((await friend.req('GET', `/api/posts/${post}`)).status, 404);
  await dead(friendLinks, 'a link to a post of the deleted account');
  assert.equal((await gone.req('GET', `/api/videos/${analysis.id}`)).status, 401);
  // what they did on other people's posts
  const fp = (await friend.ok('GET', `/api/posts/${friendPost}`)).post;
  assert.equal(fp.likes, 0);
  const cm = (await friend.ok('GET', `/api/posts/${friendPost}/comments`)).comments.find((k: any) => k.id === cid);
  assert.deepEqual([cm.deleted, cm.body, cm.author.name, cm.author.username], [true, '', null, null]);
  // follows
  const fm = await friend.ok('GET', '/api/me');
  assert.deepEqual([fm.social.followers, fm.social.following], [0, 0]);
  // messages stay, without a name
  const msgs = (await friend.ok('GET', `/api/chat/${conv}/messages`)).messages;
  const theirs = msgs.find((x: any) => x.body === 'נשחק ביום שישי?');
  assert.ok(theirs, 'the message is still in the conversation');
  assert.deepEqual([theirs.author.name, theirs.author.username], [null, null], 'shown as a deleted user');
  const dump = JSON.stringify([msgs, await friend.ok('GET', '/api/chat'), await friend.ok('GET', `/api/chat/${conv}`), await friend.ok('GET', `/api/chat/${group}`), (await friend.ok('GET', `/api/chat/${group}/messages`)).messages]);
  assert.ok(!dump.includes(goneName) && !dump.includes('אורי') && !dump.includes(email) && !dump.includes(me.id), 'nothing in the chats still identifies the person');
  assert.equal((await friend.req('POST', `/api/chat/${conv}/messages`, { body: 'אתה שם?' })).data.error, 'cannot_message');
  assert.equal((await friend.ok('GET', `/api/chat/${group}`)).role, 'owner', 'the group keeps an owner');
  assert.ok((await friend.ok('GET', `/api/chat/${group}/messages`)).messages.some((x: any) => x.body === 'מי מביא כדורים?'));
  // the address is free again
  const again = new Client();
  assert.equal((await again.ok('POST', '/api/auth/register', details(uname('Back'), email))).state, 'unverified');
  // bystanders keep everything
  assert.ok(await inFeed(third, friendPost));
});

// ---- second-hand rackets ---------------------------------------------------------------------------------
const jpeg = (n = 400) => Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(n)]);
const RACKET = { brand: 'Bullpadel', model: 'Vertex 04', shape: 'diamond', priceIls: 650, description: 'מחבט שמור, שיחקתי איתו עונה אחת.', condition: 'good', damage: 'none_known', damageNote: '', matchesKind: 'approx', matchesN: 40 };
const ANGLE_LIST = ['front', 'back', 'right', 'left', 'top'];

test('market: five angles are required to publish; drafts and their photos are private; only the seller edits', async () => {
  const { c: seller, username: sellerName } = await account('Seller', 'אבי');
  const { c: buyer, username: buyerName } = await account('Buyer', 'ליה');
  const { c: other } = await account('Watcher');
  const anon = new Client();
  assert.equal((await anon.req('GET', '/api/market')).status, 401, 'the marketplace is for signed-in members');

  // a draft can be saved half empty, and says what is missing
  const d0 = (await seller.ok('POST', '/api/market', { brand: 'Bullpadel' })).listing;
  const id = d0.id as string;
  assert.deepEqual([d0.status, d0.mine, d0.missingPhotos.length], ['draft', true, 5]);
  assert.ok(d0.missingFields.includes('model') && d0.missingFields.includes('damage') && d0.missingFields.includes('matchesKind'));
  assert.equal((await seller.req('POST', '/api/market', { priceIls: -5 })).data.error, 'invalid_listing');
  assert.equal((await seller.req('POST', '/api/market', { shape: 'square' })).data.error, 'invalid_listing');

  // publishing is refused until every field and all five angles are there, and the answer names what is missing
  let pub = await seller.req('POST', `/api/market/${id}/publish`);
  assert.deepEqual([pub.status, pub.data.error, pub.data.missingPhotos], [400, 'photos_missing', ANGLE_LIST]);
  await seller.ok('PATCH', `/api/market/${id}`, { ...RACKET, damage: 'has', damageNote: '' });
  for (const a of ANGLE_LIST.slice(0, 4)) await seller.ok('PUT', `/api/market/${id}/photos/${a}`, undefined, jpeg());
  pub = await seller.req('POST', `/api/market/${id}/publish`);
  assert.deepEqual([pub.status, pub.data.error, pub.data.missingPhotos, pub.data.missingFields], [400, 'photos_missing', ['top'], ['damageNote']], 'four angles are not five; stated damage needs its description');
  assert.equal((await seller.req('PUT', `/api/market/${id}/photos/bottom`, undefined, jpeg())).status, 404, 'only the five named angles exist');
  assert.equal((await seller.req('PUT', `/api/market/${id}/photos/top`, undefined, Buffer.from('<svg onload=alert(1)>'))).data.error, 'unsupported_type');
  assert.equal((await seller.req('PUT', `/api/market/${id}/photos/top`, undefined, jpeg(3 * 1024 * 1024 + 10))).data.error, 'photo_too_large');
  assert.equal((await seller.ok('GET', `/api/market/${id}`)).listing.missingPhotos.join(), 'top');

  // while it is a draft nobody else can see it, its photos, or change it
  const draftPhoto = (await seller.ok('GET', `/api/market/${id}`)).listing.photos.front as string;
  const photoAs = async (c: Client, path = draftPhoto) => (await fetch(BASE + path, { headers: c.cookie ? { cookie: c.cookie } : {} })).status;
  assert.equal(await photoAs(seller), 200);
  assert.equal(await photoAs(buyer), 404, 'a draft photo is private');
  assert.equal(await photoAs(anon), 401);
  assert.equal((await buyer.req('GET', `/api/market/${id}`)).status, 404);
  assert.ok(!(await buyer.ok('GET', '/api/market')).listings.some((l: any) => l.id === id));
  assert.equal((await buyer.req('POST', '/api/chat/direct', { username: sellerName, listingId: id })).data.error, 'listing_not_found');
  for (const [m, p, b] of [['PATCH', '', { priceIls: 1 }], ['POST', '/publish', undefined], ['POST', '/sold', undefined], ['POST', '/unpublish', undefined], ['DELETE', '', undefined], ['DELETE', '/photos/front', undefined]] as const)
    assert.equal((await buyer.req(m, `/api/market/${id}${p}`, b)).status, 404, `${m} ${p || '/'} by somebody else`);
  assert.equal((await buyer.req('PUT', `/api/market/${id}/photos/front`, undefined, jpeg())).status, 404);

  // "no known damage" has to be said; an unknown match count needs no number
  await seller.ok('PATCH', `/api/market/${id}`, { damage: null });
  await seller.ok('PUT', `/api/market/${id}/photos/top`, undefined, jpeg());
  pub = await seller.req('POST', `/api/market/${id}/publish`);
  assert.deepEqual([pub.data.error, pub.data.missingFields, pub.data.missingPhotos], ['incomplete', ['damage'], []]);
  await seller.ok('PATCH', `/api/market/${id}`, { damage: 'none_known', matchesKind: 'exact', matchesN: null });
  assert.deepEqual((await seller.req('POST', `/api/market/${id}/publish`)).data.missingFields, ['matchesN']);
  await seller.ok('PATCH', `/api/market/${id}`, { matchesKind: 'unknown' });
  assert.equal((await seller.ok('POST', `/api/market/${id}/publish`)).status, 'published');

  // the buyer finds it, sees five photos and the facts, and nothing only the seller should get
  const found = (await buyer.ok('GET', '/api/market?q=vertex')).listings.find((l: any) => l.id === id);
  assert.ok(found, 'search by model');
  assert.ok(!(await buyer.ok('GET', '/api/market?shape=round')).listings.some((l: any) => l.id === id));
  assert.deepEqual([found.mine, found.status, found.priceIls, found.condition, found.damage, found.matchesKind, found.matchesN, found.seller.name], [false, 'published', 650, 'good', 'none_known', 'unknown', null, 'אבי']);
  assert.deepEqual(found.missingFields, []);
  assert.ok(!JSON.stringify(found).includes('u_'), 'no user ids');
  const full = (await buyer.ok('GET', `/api/market/${id}`)).listing;
  for (const a of ANGLE_LIST) { const r = await fetch(BASE + full.photos[a], { headers: { cookie: buyer.cookie } }); assert.deepEqual([r.status, r.headers.get('content-type')], [200, 'image/jpeg'], a); }
  assert.equal(await photoAs(anon, full.photos.front), 401, 'photos need a session even when published');

  // contact through chat: a message request that carries the listing
  const conv = (await buyer.ok('POST', '/api/chat/direct', { username: sellerName, listingId: id, body: 'עדיין זמין?' })).id;
  const req = (await seller.ok('GET', '/api/chat')).conversations.find((c: any) => c.id === conv);
  assert.equal(req.state, 'requested', 'first contact is a request, as for any message');
  const msg = (await seller.ok('GET', `/api/chat/${conv}/messages`)).messages.at(-1);
  assert.deepEqual([msg.kind, msg.body, msg.listing.id, msg.listing.model, msg.listing.priceIls, msg.listing.status], ['text', 'עדיין זמין?', id, 'Vertex 04', 650, 'published']);
  await buyer.ok('POST', '/api/chat/direct', { username: sellerName, body: 'אפשר לראות אותו מחר?' });
  await buyer.ok('POST', '/api/chat/direct', { username: sellerName, body: 'אני מתל אביב' });
  assert.equal((await buyer.req('POST', '/api/chat/direct', { username: sellerName, listingId: id })).data.error, 'request_pending', 'the three-message limit before acceptance still applies');
  await seller.ok('POST', `/api/chat/${conv}/accept`);
  await seller.ok('POST', `/api/chat/${conv}/messages`, { body: 'כן, זמין' });

  // the seller edits; a published listing cannot be edited into an incomplete one or lose a photo
  assert.equal((await seller.ok('PATCH', `/api/market/${id}`, { priceIls: 600 })).listing.priceIls, 600);
  const bad = await seller.req('PATCH', `/api/market/${id}`, { description: 'קצר' });
  assert.deepEqual([bad.status, bad.data.error, bad.data.missingFields], [400, 'incomplete', ['description']]);
  assert.equal((await seller.req('DELETE', `/api/market/${id}/photos/left`)).data.error, 'photo_required');
  const before = full.photos.left as string;
  const after = (await seller.ok('PUT', `/api/market/${id}/photos/left`, undefined, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), randomBytes(200)]))).url as string;
  assert.notEqual(after, before, 'a replaced angle gets a new address');
  assert.equal((await fetch(BASE + after, { headers: { cookie: buyer.cookie } })).headers.get('content-type'), 'image/png');

  // sold: still listed, marked; the chat card follows
  assert.equal((await seller.ok('POST', `/api/market/${id}/sold`)).status, 'sold');
  assert.equal((await buyer.ok('GET', '/api/market')).listings.find((l: any) => l.id === id).status, 'sold');
  assert.equal((await buyer.ok('GET', `/api/chat/${conv}/messages`)).messages.find((x: any) => x.listing).listing.status, 'sold');
  assert.ok((await buyer.ok('GET', `/api/market/${id}`)).listing.soldAt);

  // reporting hides it for the reporter; the seller cannot report their own
  assert.equal((await seller.req('POST', '/api/flags', { targetType: 'listing', targetId: id, reason: 'spam' })).status, 404);
  await other.ok('POST', '/api/flags', { targetType: 'listing', targetId: id, reason: 'spam' });
  assert.ok(!(await other.ok('GET', '/api/market')).listings.some((l: any) => l.id === id));
  assert.ok((await buyer.ok('GET', '/api/market')).listings.some((l: any) => l.id === id));

  // blocking: the listing, its photos and the chat card disappear, and contact is refused
  await seller.ok('POST', `/api/market/${id}/publish`);
  await seller.ok('POST', '/api/blocks', { username: buyerName });
  assert.equal((await buyer.req('GET', `/api/market/${id}`)).status, 404);
  assert.equal(await photoAs(buyer, full.photos.front), 404);
  assert.ok(!(await buyer.ok('GET', '/api/market')).listings.some((l: any) => l.id === id));
  assert.deepEqual((await buyer.ok('GET', `/api/chat/${conv}/messages`)).messages.find((x: any) => x.listing).listing, { unavailable: true });
  assert.equal((await buyer.req('POST', '/api/chat/direct', { username: sellerName, listingId: id })).data.error, 'cannot_message');
  await seller.ok('DELETE', `/api/blocks/${buyerName}`);

  // back to a draft hides it again; deleting removes the photos
  await seller.ok('POST', `/api/market/${id}/unpublish`);
  assert.equal((await buyer.req('GET', `/api/market/${id}`)).status, 404);
  assert.equal(await photoAs(buyer, full.photos.front), 404);
  assert.deepEqual((await seller.ok('GET', '/api/market/mine')).listings.map((l: any) => [l.id, l.status]), [[id, 'draft']]);
  await seller.ok('DELETE', `/api/market/${id}`);
  assert.equal(await photoAs(seller, full.photos.front), 404);
  assert.deepEqual((await seller.ok('GET', '/api/market/mine')).listings, []);
});

test('market: deleting an account removes its listings and photos', async () => {
  const { c: seller, username } = await account('Quit');
  const { c: buyer } = await account('Stay');
  const id = (await seller.ok('POST', '/api/market', RACKET)).listing.id;
  for (const a of ANGLE_LIST) await seller.ok('PUT', `/api/market/${id}/photos/${a}`, undefined, jpeg());
  await seller.ok('POST', `/api/market/${id}/publish`);
  const photo = (await buyer.ok('GET', `/api/market/${id}`)).listing.photos.top;
  await seller.ok('POST', '/api/account/delete', { password: PW, confirmUsername: username });
  assert.equal((await buyer.req('GET', `/api/market/${id}`)).status, 404);
  assert.equal((await fetch(BASE + photo, { headers: { cookie: buyer.cookie } })).status, 404);
  assert.ok(!(await buyer.ok('GET', '/api/market')).listings.some((l: any) => l.id === id));
});

// ---- highlight reels ----------------------------------------------------------------------------------------
const waitReel = async (c: Client, pred: (r: any) => boolean, what: string) => {
  let r: any;
  for (let i = 0; i < 130; i++) { r = (await c.ok('GET', '/api/reel')).reel; if (r && pred(r)) return r; await sleep(300); }
  throw new Error(`timeout waiting for reel ${what}; last: ${JSON.stringify({ status: r?.status, detail: r?.statusDetail, draft: r?.draft?.token })}`);
};
const waitReelSpec = async (pred: (s: ReelSpec) => boolean) => {
  for (let i = 0; i < 130; i++) { const c = [...svc.reels].reverse().find(pred); if (c) return c; await sleep(300); }
  throw new Error('reel was never dispatched to the media service');
};
const reelLinks = async (viewer: Client, owner: string) => { const r = (await viewer.ok('GET', `/api/users/${owner}`)).reel; return r ? { clip: r.videoUrl as string, poster: r.posterUrl as string } : null; };

test('reel: draft, render, edit, publish; a failed or newer render never replaces what is published', async () => {
  svc.mode = 'auto'; svc.reelMode = 'hold';
  const { c: owner, username: ownerName } = await account('Reel', 'נועה לוי');
  const { c: viewer } = await account('Reelv', 'דנה');
  const { c: thief } = await account('Reelt', 'אורח');
  const theirs = await thief.upload();
  const mine = await owner.upload();
  await owner.waitFor(mine.id, (d) => d.video.status === 'ready', 'analysis');

  assert.equal((await owner.ok('GET', '/api/reel')).reel, null);
  assert.deepEqual((await owner.ok('GET', '/api/reel/videos')).videos.map((v: any) => v.id), [mine.id], 'only the owner\'s own analysed uploads are offered');
  assert.equal((await owner.req('POST', '/api/reel/sources', { videoIds: [theirs.id] })).data.error, 'video_not_found', 'somebody else\'s video is not a source');
  assert.equal((await owner.req('POST', '/api/reel/render', { auto: true })).data.error, 'no_sources', 'nothing to render yet');
  let reel = (await owner.ok('POST', '/api/reel/sources', { videoIds: [mine.id] })).reel;
  assert.deepEqual([reel.status, reel.sources.length, reel.sources[0].kind, reel.draft, reel.published], ['empty', 1, 'video', null, null]);
  assert.equal((await owner.ok('POST', '/api/reel/sources', { videoIds: [mine.id] })).reel.sources.length, 1, 'the same video is one source');

  // a new upload just for the reel
  const file = randomBytes(5000);
  assert.equal((await owner.req('POST', '/api/reel/sources/upload', { filename: 'x.exe', size: 10, contentType: 'application/octet-stream' })).data.error, 'unsupported_type');
  const up = await owner.ok('POST', '/api/reel/sources/upload', { filename: 'ערב חמישי.mov', size: file.length, contentType: 'video/quicktime' });
  assert.equal((await owner.req('POST', '/api/reel/render', { auto: true })).data.error, 'upload_in_progress');
  assert.equal((await thief.req('PUT', `/api/reel/sources/${up.id}/parts/1`, undefined, file)).status, 404, 'only the owner uploads into their draft');
  await owner.ok('PUT', `/api/reel/sources/${up.id}/parts/1`, undefined, file);
  assert.deepEqual((await owner.ok('GET', `/api/reel/sources/${up.id}/upload`)).uploadedParts, [1]);
  assert.equal((await owner.ok('POST', `/api/reel/sources/${up.id}/complete`)).status, 'ready');
  assert.equal((await owner.ok('POST', `/api/reel/sources/${up.id}/complete`)).status, 'ready', 'completing twice changes nothing');

  // automatic creation: the draft is saved, then rendered; the page can be closed meanwhile
  reel = (await owner.ok('POST', '/api/reel/render', { auto: true })).reel;
  assert.equal(reel.status, 'queued');
  const s1 = await waitReelSpec((s) => s.title === 'נועה לוי');
  assert.deepEqual([s1.brand, s1.segments, s1.sources.length, s1.sources.map((s) => s.analysed).sort().join()], ['VolleyAlley', null, 2, 'false,true']);
  assert.ok(Array.isArray(s1.sources.find((s) => s.analysed)!.candidates), 'the analysis offers its exchanges');
  assert.equal((await waitReel(owner, (r) => r.status === 'rendering', 'rendering')).draft, null);
  // the owner asks again before the first run finished: the first run can no longer write or report anything
  await owner.ok('POST', '/api/reel/render', { auto: true });
  const s2 = await waitReelSpec((s) => s.reel_id === s1.reel_id && s.token !== s1.token);
  assert.equal((await putReel(s1, 'reel.mp4', 'OLD')).status, 409, 'an upload of the older run is refused');
  assert.equal((await (await reelDone(s1, { ok: true, duration: 12, width: 720, height: 1280, segments: [] })).json() as any).ignored, true);
  assert.equal((await owner.ok('GET', '/api/reel')).reel.draft, null);
  assert.equal((await (await deliverReel(s2)).json() as any).ok, true);
  reel = await waitReel(owner, (r) => r.status === 'ready', 'ready');
  assert.deepEqual([reel.draft.token, reel.draft.stale, reel.draft.published, reel.draft.segments.length, reel.segments.length, reel.published], [s2.token, false, false, 2, 2, null]);
  assert.ok(reel.draft.segments.some((g: any) => g.uncertain) && reel.draft.segments.every((g: any) => reel.sources.some((s: any) => s.id === g.sourceId)), 'each excerpt names its source; a guess is marked');
  assert.equal((await (await reelDone(s2, { ok: false, error: 'late', retryable: false })).json() as any).ignored, true, 'a repeated callback changes nothing');
  assert.equal((await owner.ok('GET', '/api/reel')).reel.status, 'ready');
  const draft1 = { clip: reel.draft.videoUrl as string, poster: reel.draft.posterUrl as string };
  await alive(draft1, 'the owner previews the exact render');
  assert.match((await getBytes(draft1.clip)).text, new RegExp(`^REEL\\[${s2.token}\\]`));

  // nobody else: not on the profile, not with the owner's link shape, not the sources
  assert.equal(await reelLinks(viewer, ownerName), null, 'a draft is not on the profile');
  assert.equal((await viewer.ok('GET', '/api/reel')).reel, null);
  assert.equal((await getBytes(draft1.clip.split('?')[0])).status, 403, 'no signature, no draft');
  assert.equal((await getBytes(`/internal/reels/${s2.reel_id}/src/${up.id}`)).status, 403, 'an uploaded source has no public address');
  assert.equal((await viewer.req('DELETE', `/api/reel/sources/${up.id}`)).status, 404);

  // publishing: an explicit confirmation, and the render the owner watched
  assert.equal((await owner.req('POST', '/api/reel/publish', { token: s2.token })).data.error, 'rights_not_confirmed');
  assert.equal((await owner.req('POST', '/api/reel/publish', { confirmRights: true, token: s1.token })).data.error, 'not_ready');
  reel = (await owner.ok('POST', '/api/reel/publish', { confirmRights: true, token: s2.token })).reel;
  assert.deepEqual([reel.published.token, reel.draft.published], [s2.token, true]);
  const seen1 = (await reelLinks(viewer, ownerName))!;
  await alive(seen1, 'a signed-in member watches the published reel');
  assert.match((await getBytes(seen1.clip, { range: 'bytes=0-3' })).text, /^REEL$/, 'seeking works');
  assert.notEqual(seen1.clip.split('?')[0], (await reelLinks(thief, ownerName))!.clip.split('?')[0], 'each viewer gets a link of their own');
  assert.equal((await viewer.req('GET', `/api/videos/${mine.id}`)).status, 404, 'the analysis behind the reel stays private');
  assert.equal((await getBytes(seen1.clip.replace(/\/u_[a-z0-9]+\//, '/a/'))).status, 403, 'a viewer\'s signature does not open the owner\'s address');

  // the owner changes one excerpt; the render fails: the draft and the published reel are both still there
  const upSrc = reel.sources.find((s: any) => s.kind === 'upload');
  assert.deepEqual([upSrc.duration, upSrc.hasAudio, upSrc.candidates.length], [30, true, 1], 'what the service learned about an unanalysed upload is kept for the editor');
  const edit = reel.segments.map((g: any) => (g.sourceId === upSrc.id ? { sourceId: g.sourceId, start: 10, end: 16.5 } : { sourceId: g.sourceId, start: g.start, end: g.end }));
  assert.equal((await owner.req('POST', '/api/reel/render', { segments: [{ sourceId: upSrc.id, start: 1, end: 2 }] })).data.error, 'segment_too_short');
  assert.equal((await owner.req('POST', '/api/reel/render', { segments: [{ sourceId: upSrc.id, start: 1, end: 9 }, { sourceId: upSrc.id, start: 5, end: 12 }] })).data.error, 'segments_overlap');
  assert.equal((await owner.req('POST', '/api/reel/render', { segments: [{ sourceId: upSrc.id, start: 25, end: 40 }] })).data.error, 'segment_outside_source');
  assert.equal((await owner.req('POST', '/api/reel/render', { segments: [{ sourceId: 'rs_nope', start: 1, end: 9 }] })).data.error, 'unknown_source');
  reel = (await owner.ok('POST', '/api/reel/render', { segments: edit, mute: true })).reel;
  assert.deepEqual([reel.status, reel.draft.stale, reel.draft.token, reel.published.token, reel.mute], ['queued', true, s2.token, s2.token, true]);
  const s3 = await waitReelSpec((s) => s.reel_id === s1.reel_id && ![s1.token, s2.token].includes(s.token));
  assert.deepEqual([s3.mute, s3.segments!.find((g) => g.source === upSrc.id)], [true, { source: upSrc.id, start: 10, end: 16.5 }]);
  await reelDone(s3, { ok: false, error: 'ffmpeg reel step failed', retryable: false });
  reel = await waitReel(owner, (r) => r.status === 'failed', 'failed');
  assert.deepEqual([reel.draft.token, reel.published.token, reel.segments.find((g: any) => g.sourceId === upSrc.id).start], [s2.token, s2.token, 10], 'the edit, the last render and the published reel survive a failure');
  await alive(seen1, 'the published reel during a failed re-render');
  assert.equal((await owner.req('POST', '/api/reel/publish', { confirmRights: true, token: s3.token })).data.error, 'not_ready', 'a render that failed cannot be published');

  // retry: a new run; ready as a draft, published only when the owner says so
  await owner.ok('POST', '/api/reel/retry');
  assert.equal((await owner.req('POST', '/api/reel/retry')).data.error, 'not_failed');
  const s4 = await waitReelSpec((s) => s.reel_id === s1.reel_id && ![s1.token, s2.token, s3.token].includes(s.token));
  await deliverReel(s4);
  reel = await waitReel(owner, (r) => r.status === 'ready' && r.draft.token === s4.token, 'second draft');
  assert.deepEqual([reel.draft.stale, reel.draft.published, reel.published.token], [false, false, s2.token]);
  await alive(seen1, 'the old reel stays up while the replacement waits for the owner');
  assert.equal((await getBytes(draft1.clip.replace(s2.token, s4.token))).status, 403, 'a signature for one render does not open another');
  await owner.ok('POST', '/api/reel/publish', { confirmRights: true, token: s4.token });
  await dead(seen1, 'the replaced render is gone');
  const seen2 = (await reelLinks(viewer, ownerName))!;
  await alive(seen2, 'the replacement');
  assert.match((await getBytes(seen2.clip)).text, new RegExp(`^REEL\\[${s4.token}\\]`));

  // unpublish: links stop at once; the draft stays and can be published again
  reel = (await owner.ok('POST', '/api/reel/unpublish')).reel;
  assert.deepEqual([reel.published, reel.draft.token], [null, s4.token]);
  await dead(seen2, 'unpublished');
  assert.equal(await reelLinks(viewer, ownerName), null);
  await alive({ clip: reel.draft.videoUrl, poster: reel.draft.posterUrl }, 'the owner still has the draft');
  await owner.ok('POST', '/api/reel/publish', { confirmRights: true, token: s4.token });
  const seen3 = (await reelLinks(viewer, ownerName))!;
  await alive(seen3, 'published again');

  // deleting an analysis removes it as a source; discarding the draft leaves the published reel
  await owner.ok('DELETE', `/api/videos/${mine.id}`);
  reel = (await owner.ok('GET', '/api/reel')).reel;
  assert.deepEqual([reel.sources.map((s: any) => s.kind), reel.segments.map((g: any) => g.sourceId)], [['upload'], [upSrc.id]]);
  reel = (await owner.ok('DELETE', '/api/reel/draft')).reel;
  assert.deepEqual([reel.status, reel.sources.length, reel.draft, reel.published.token], ['empty', 0, null, s4.token]);
  await alive(seen3, 'the published reel after the draft was discarded');
  assert.equal((await getBytes(`/internal/reels/${s1.reel_id}/src/${upSrc.id}?${s4.sources.find((s) => s.id === upSrc.id)!.url.split('?')[1]}`)).status, 404, 'the uploaded source is deleted with the draft');
  svc.reelMode = 'auto';
});

test('reel: private profiles, removed followers, blocks and account deletion cut access to links already issued', async () => {
  svc.mode = 'auto'; svc.reelMode = 'auto';
  const { c: owner, username: ownerName } = await account('Rpriv', 'יואב');
  const { c: fan, username: fanName } = await account('Rfan', 'נועה');
  const { c: other, username: otherName } = await account('Rother', 'דנה');
  const file = randomBytes(3000);
  const up = await owner.ok('POST', '/api/reel/sources/upload', { filename: 'a.mp4', size: file.length, contentType: 'video/mp4' });
  await owner.ok('PUT', `/api/reel/sources/${up.id}/parts/1`, undefined, file);
  await owner.ok('POST', `/api/reel/sources/${up.id}/complete`);
  await owner.ok('POST', '/api/reel/render', { auto: true });
  const r = await waitReel(owner, (x) => x.status === 'ready', 'ready');
  await owner.ok('POST', '/api/reel/publish', { confirmRights: true, token: r.draft.token });
  await fan.ok('PUT', `/api/users/${ownerName}/follow`);
  const fanL = (await reelLinks(fan, ownerName))!, otherL = (await reelLinks(other, ownerName))!;
  await alive(fanL, 'open profile, follower'); await alive(otherL, 'open profile, any member');

  await owner.ok('PUT', '/api/privacy', { isPrivate: true });
  await alive(fanL, 'approved follower of a private profile');
  await dead(otherL, 'a stranger after the profile became private');
  const restricted = await other.ok('GET', `/api/users/${ownerName}`);
  assert.deepEqual([restricted.restricted, restricted.reel], [true, null]);
  await owner.ok('DELETE', `/api/followers/${fanName}`);
  await dead(fanL, 'a removed follower');
  assert.equal((await fan.ok('GET', `/api/users/${ownerName}`)).reel, null);

  await owner.ok('PUT', '/api/privacy', { isPrivate: false });
  await alive(otherL, 'open again');
  await owner.ok('POST', '/api/blocks', { username: otherName });
  await dead(otherL, 'blocked by the owner');
  assert.equal((await other.req('GET', `/api/users/${ownerName}`)).data.reel ?? null, null);
  await owner.ok('DELETE', `/api/blocks/${otherName}`);
  await other.ok('POST', '/api/blocks', { username: ownerName });
  await dead(otherL, 'the viewer blocked the owner');
  await other.ok('DELETE', `/api/blocks/${ownerName}`);
  await alive(otherL, 'unblocked');
  // signing out everywhere ends the viewer's links too
  await other.ok('POST', '/api/auth/logout');
  await dead(otherL, 'the viewer has no session any more');
  await alive(fanL, 'another viewer is unaffected');
});

// ---- venue directory, discovery, communities ---------------------------------------------------------------
const el = (type: string, id: number, lat: number, lon: number, tags: Record<string, string>) => (type === 'node' ? { type, id, lat, lon, tags } : { type, id, center: { lat, lon }, tags });
const OSM_HAIFA = [el('way', 7, 32.8, 35.0, { sport: 'padel', name: 'Ace Padel Club', 'addr:city': 'חיפה' })];
const OSM_TLV = [
  el('way', 2, 32.08, 34.78, { sport: 'padel', name: 'Ace Padel Club', 'name:he': 'אייס פאדל', 'addr:city': 'תל אביב', 'addr:street': 'רוקח', 'addr:housenumber': '12', phone: '+972 3-555-0100', website: 'https://ace.example.test' }),
  el('node', 4, 32.0801, 34.7801, { sport: 'padel', name: 'Ace Padel Club' }), // a pitch of the same venue
  el('node', 5, 32.0802, 34.7802, { sport: 'padel' }), // an unnamed pitch
  el('node', 6, 32.086, 34.786, { sport: 'tennis;padel', name: 'Ace Padel' }), // the same place under a shorter name, or a neighbour?
  el('node', 1, 32.05, 34.76, { sport: 'padel', name: 'Padel Time' }), // probably the venue the app already knows, which has no place on record
];
const adminQueue = async (admin: Client) => admin.ok('GET', '/api/admin/venues');
const syncUntil = async (admin: Client, provider: 'osm' | 'google') => {
  const seen: string[] = [];
  for (let i = 0; i < 12; i++) {
    const r = (await admin.ok('POST', '/api/admin/venues/sync/run', { provider })).started[provider] as string;
    seen.push(r);
    if (['done', 'capped', 'failed', 'disabled', 'no_key'].includes(r)) return seen;
  }
  throw new Error(`sync did not finish: ${seen.join()}`);
};

test('venues: discovery is idempotent, capped and resumable; a venue has exactly one community; browsing never calls a provider', async () => {
  svc.mode = 'auto';
  const admin = new Client();
  await admin.ok('POST', '/api/auth/register', details('Venueadmin', 'venueadmin@example.test'));
  const adminMe = await admin.ok('POST', '/api/auth/code', { code: await lastCode('venueadmin@example.test') });
  assert.equal(adminMe.username.toLowerCase(), 'venueadmin');
  assert.equal((await admin.ok('GET', '/api/me')).isAdmin, true);
  const { c: a, username: an } = await account('Vena', 'עומר');
  const { c: b, username: bn } = await account('Venb', 'דנה');
  const { c: x } = await account('Venc', 'יואב');
  assert.equal((await a.ok('GET', '/api/me')).isAdmin, false);
  for (const [m, p] of [['GET', '/api/admin/venues'], ['POST', '/api/admin/venues/sync/run'], ['POST', '/api/admin/venues/c_padeltime/close'], ['PATCH', '/api/admin/venues/c_padeltime']] as const) assert.equal((await a.req(m, p, m === 'GET' ? undefined : {})).status, 404, `${p} is for admins`);

  // a suggestion another test in this file left waiting is not this test's subject
  const left = (await adminQueue(admin)).counts.waiting;
  // -- first import, interrupted in the middle by a provider error
  svc.osm = { '32.4': OSM_HAIFA, '31.9': OSM_TLV };
  svc.provider.failOsmAt = 2;
  assert.deepEqual((await admin.ok('POST', '/api/admin/venues/sync/run', { provider: 'osm' })).started, { osm: 'will_retry' });
  let st = (await adminQueue(admin)).sync;
  assert.deepEqual([st.runs[0].status, st.runs[0].step, st.runs[0].failures, st.runs[0].error, svc.provider.osm], ['running', 1, 1, 'http_500', 2], 'the checkpoint stays at the search that failed');
  assert.deepEqual(await syncUntil(admin, 'osm'), ['advanced', 'done'], 'the run resumes where it stopped');
  let q = await adminQueue(admin);
  assert.deepEqual([q.sync.runs[0].status, q.sync.runs[0].requests, svc.provider.osm, q.sync.gaps.osm], ['done', 8, 8, []], 'seven regions, one of them asked twice');
  const names = () => q.queue.filter((c: any) => c.source === 'osm').map((c: any) => `${c.name}|${c.city ?? ''}`).sort();
  assert.deepEqual(names(), ['Ace Padel Club|חיפה', 'Ace Padel Club|תל אביב', 'Ace Padel|', 'Padel Time|'], 'one candidate per venue: pitches collapse, branches stay apart');
  const cand = (name: string, city = '') => q.queue.find((c: any) => c.name === name && (c.city ?? '') === city);
  const aceTlv = cand('Ace Padel Club', 'תל אביב'), aceHaifa = cand('Ace Padel Club', 'חיפה'), aceShort = cand('Ace Padel'), ptDup = cand('Padel Time');
  assert.deepEqual([aceShort.evidence.possibleDuplicateOf, ptDup.evidence.possibleDuplicateOf, aceTlv.evidence.possibleDuplicateOf, aceHaifa.evidence.possibleDuplicateOf], [aceTlv.id, 'c_padeltime', null, null], 'ambiguous matches wait for a person, with what they may duplicate');
  // other tests in this file may have left a member's suggestion waiting; the search added exactly four
  assert.deepEqual([q.counts.verified, q.counts.communities, q.counts.waiting - left], [2, 0, 4]);
  // nothing a search found is visible to members before review
  const dir0 = await a.ok('GET', '/api/venues');
  assert.deepEqual(dir0.venues.map((v: any) => v.name).sort(), ['Padel Game Time', 'Padel Time']);
  assert.equal(dir0.isAdmin, false);

  // -- an identical second run changes nothing
  assert.deepEqual(await syncUntil(admin, 'osm'), ['advanced', 'done']);
  q = await adminQueue(admin);
  assert.deepEqual([q.sync.runs[0].candidates, q.sync.runs[0].matched, q.counts.waiting - left, names().length], [0, 4, 4, 4], 'the second run only recognises what it already has');

  // -- review: verify, reject, merge
  const v1 = await admin.ok('POST', `/api/admin/venues/${aceTlv.id}/verify`);
  const [v2, j1, j2] = await Promise.all([admin.ok('POST', `/api/admin/venues/${aceTlv.id}/verify`), a.ok('POST', `/api/venues/${aceTlv.id}/join`), b.ok('POST', `/api/venues/${aceTlv.id}/join`)]);
  assert.deepEqual([v2.conversationId, j1.conversationId, j2.conversationId], [v1.conversationId, v1.conversationId, v1.conversationId], 'verifying twice and joining at the same moment end in one community');
  const conv = v1.conversationId as string;
  const vh = await admin.ok('POST', `/api/admin/venues/${aceHaifa.id}/verify`);
  assert.notEqual(vh.conversationId, conv, 'a branch in another city is its own venue and community');
  await admin.ok('POST', `/api/admin/venues/${aceShort.id}/merge`, { into: aceTlv.id });
  await admin.ok('POST', `/api/admin/venues/${ptDup.id}/reject`);
  assert.equal((await admin.req('POST', `/api/admin/venues/${aceTlv.id}/reject`)).data.error, 'already_verified', 'a verified venue is closed or merged, never dropped');
  assert.deepEqual(await syncUntil(admin, 'osm'), ['advanced', 'done']);
  q = await adminQueue(admin);
  assert.deepEqual([q.sync.runs[0].candidates, q.counts.waiting - left, q.counts.verified, q.counts.communities], [0, 0, 4, 2], 'a merged or rejected candidate is not proposed again');

  // -- Google: ids only, capped, and nothing but ids stored
  const g0 = svc.provider.google;
  assert.deepEqual((await syncUntil(admin, 'google')).pop(), 'capped');
  q = await adminQueue(admin);
  const run = q.sync.runs[0];
  assert.deepEqual([run.provider, run.status, run.requests, run.request_cap, svc.provider.google - g0], ['google', 'capped', 10, 10, 10], 'the run stops at its request cap');
  assert.ok(svc.provider.googleCalls.every((c) => c.mask === 'places.id,nextPageToken' && c.key === 'test-places-key' && c.region === 'IL'), 'every request asks for place ids only');
  assert.deepEqual([run.results, run.candidates, run.matched], [65, 60, 5], 'three pages of one search, and ids seen again are recognised');
  assert.ok(q.sync.gaps.capped.includes('google:tel-aviv'), 'a search that hit the result limit is reported as incomplete coverage');
  assert.ok(q.sync.gaps.google.length > 20, 'searches the capped run never reached are reported');
  const gq = q.queue.filter((c: any) => c.source === 'google');
  assert.equal(gq.length, 60);
  assert.ok(gq.every((c: any) => c.name === 'מועמד לבדיקה' && !c.address && !c.phone && !c.website && c.lat === null && c.external[0].provider === 'google' && /^ChIJ/.test(c.external[0].id)), 'a Google candidate is a place id and nothing else');
  assert.deepEqual((await syncUntil(admin, 'google')).pop(), 'capped');
  assert.equal((await adminQueue(admin)).queue.filter((c: any) => c.source === 'google').length, 60, 'a second run adds no duplicates');
  // settings: the schedule is 14 days unless an admin picks 7 or 30; a provider can be switched off
  assert.deepEqual([q.sync.intervalDays, q.sync.requestCap, q.sync.osm, q.sync.google], [14, 10, true, true]);
  assert.equal((await admin.req('PUT', '/api/admin/venues/sync', { intervalDays: 10 })).status, 400);
  const set = (await admin.ok('PUT', '/api/admin/venues/sync', { intervalDays: 30, google: false })).sync;
  assert.deepEqual([set.intervalDays, set.google], [30, false]);
  assert.deepEqual((await admin.ok('POST', '/api/admin/venues/sync/run', { provider: 'google' })).started, { google: 'disabled' });

  // ======== from here on: members browse, chat and propose matches. No provider request may happen. ========
  const before = { osm: svc.provider.osm, google: svc.provider.google };

  // -- venue details: only verified fields; actions only with a verified destination
  let v = (await a.ok('GET', `/api/venues/${aceTlv.id}`)).venue;
  assert.deepEqual([v.name, v.nameHe, v.city, v.address, v.phone, v.phoneHref, v.website, v.booking, v.attribution], ['Ace Padel Club', 'אייס פאדל', 'תל אביב', 'רוקח 12, תל אביב', '+972 3-555-0100', 'tel:+97235550100', 'https://ace.example.test', 'site', 'osm'], 'what the admin approved, with its source; a plain website is not a booking link');
  assert.deepEqual([v.location, v.details.phone.source, typeof v.details.phone.verifiedAt], [{ lat: 32.08, lng: 34.78 }, 'osm', 'number']);
  for (const bad of [{ bookingUrl: 'http://ace.example.test/book' }, { bookingUrl: 'javascript:alert(1)' }, { bookingAppUrl: 'javascript://x' }, { phone: 'call me' }, { lat: 10, lng: 10 }]) assert.equal((await admin.req('PATCH', `/api/admin/venues/${aceTlv.id}`, bad)).status, 400, JSON.stringify(bad));
  await admin.ok('PATCH', `/api/admin/venues/${aceTlv.id}`, { bookingUrl: 'https://book.example.test/ace', bookingAppUrl: 'playtomic://tenant/ace', aliases: ['אייס', 'ACE TLV'], description: 'ארבעה מגרשים מקורים', courtsN: 4, source: 'venue' });
  v = (await a.ok('GET', `/api/venues/${aceTlv.id}`)).venue;
  assert.deepEqual([v.booking, v.bookingUrl, v.bookingAppUrl, v.details.booking_url.source, v.courtsN], ['book', 'https://book.example.test/ace', 'playtomic://tenant/ace', 'venue', 4]);
  const partial = (await a.ok('GET', '/api/venues/c_padeltime')).venue;
  assert.deepEqual([partial.address, partial.phone, partial.phoneHref, partial.location, partial.booking, partial.bookingUrl, partial.website], [null, null, null, null, null, null, null], 'a venue with nothing verified offers no action');
  const haifa = (await a.ok('GET', `/api/venues/${aceHaifa.id}`)).venue;
  assert.deepEqual([haifa.city, haifa.phone, haifa.booking, haifa.location], ['חיפה', null, null, { lat: 32.8, lng: 35 }], 'the branch has its own details');

  // -- directory: search in Hebrew and English, aliases, city filter, joined
  const find = async (c: Client, qs: string) => (await c.ok('GET', `/api/venues?${qs}`)).venues.map((k: any) => `${k.name}|${k.city ?? ''}`);
  assert.deepEqual(await find(a, 'q=ace'), ['Ace Padel Club|חיפה', 'Ace Padel Club|תל אביב']);
  assert.deepEqual(await find(a, `q=${encodeURIComponent('אייס')}`), ['Ace Padel Club|תל אביב'], 'the Hebrew name and aliases are searchable');
  assert.deepEqual(await find(a, 'q=ACE%20tlv'), ['Ace Padel Club|תל אביב']);
  assert.deepEqual(await find(a, `city=${encodeURIComponent('חיפה')}`), ['Ace Padel Club|חיפה']);
  assert.deepEqual(await find(a, 'joined=1'), ['Ace Padel Club|תל אביב']);
  assert.deepEqual(await find(x, 'joined=1'), []);
  assert.deepEqual((await a.ok('GET', '/api/venues')).cities.map((c: any) => c.city), ['חיפה', 'תל אביב']);
  // a missing venue is suggested, not created
  const sug = await x.ok('POST', '/api/venues/suggest', { name: 'Padel Yam', city: 'נתניה', note: 'ליד החוף' });
  assert.equal(sug.venue.status, 'suggested');
  assert.equal((await x.ok('POST', '/api/venues/suggest', { name: 'padel yam', city: 'נתניה' })).existing, true);
  assert.equal((await x.ok('POST', '/api/venues/suggest', { name: 'Ace Padel Club', city: 'חיפה' })).existing, true, 'a venue that exists is pointed out instead');
  assert.deepEqual((await x.ok('GET', '/api/venues')).suggested.map((c: any) => c.name), ['Padel Yam']);
  assert.deepEqual(await find(a, 'q=yam'), []);
  assert.equal((await x.req('POST', `/api/venues/${sug.venue.id}/join`)).status, 404, 'no community before verification');

  // -- before joining: that the community exists and how big it is; no messages, no names
  const pre = (await x.ok('GET', `/api/venues/${aceTlv.id}`)).venue.community;
  assert.deepEqual([pre.id, pre.joined, pre.members, pre.unread], [null, false, 2, 0]);
  for (const [m, p] of [['GET', `/api/chat/${conv}`], ['GET', `/api/chat/${conv}/messages`], ['POST', `/api/chat/${conv}/messages`], ['POST', `/api/chat/${conv}/games`]] as const) assert.equal((await x.req(m, p, m === 'GET' ? undefined : { body: 'x' })).status, 404, `${p} before joining`);

  // -- the community chat: venue card, messages, unread, mute
  const head = await a.ok('GET', `/api/chat/${conv}`);
  assert.deepEqual([head.kind, head.title, head.venue.id, head.venue.city, head.venue.address, head.venue.booking, head.role, head.muted], ['group', 'Ace Padel Club', aceTlv.id, 'תל אביב', 'רוקח 12, תל אביב', 'book', 'member', false]);
  assert.equal((await a.req('PATCH', `/api/chat/${conv}`, { title: 'שלי' })).status, 403, 'a community has no owner among its members');
  await a.ok('POST', `/api/chat/${conv}/messages`, { body: 'מי בא הערב?' });
  const listed = await convIn(b, conv);
  assert.deepEqual([listed.venue.id, listed.venue.name, listed.unread, listed.muted], [aceTlv.id, 'Ace Padel Club', 1, false]);
  assert.equal((await b.ok('GET', '/api/chat/unread')).unread, 1);
  assert.equal((await b.ok('GET', `/api/venues/${aceTlv.id}`)).venue.community.unread, 1);
  assert.equal((await b.ok('POST', `/api/venues/${aceTlv.id}/mute`, { muted: true })).muted, true);
  assert.equal((await b.ok('GET', '/api/chat/unread')).unread, 0, 'a muted community does not count');
  assert.equal((await convIn(b, conv)).muted, true);
  await b.ok('POST', `/api/venues/${aceTlv.id}/mute`, { muted: false });
  // direct chats and private groups are untouched
  const grp = (await a.ok('POST', '/api/chat/groups', { title: 'חמישי', usernames: [bn] })).id;
  assert.deepEqual([(await a.ok('GET', `/api/chat/${grp}`)).venue, (await convIn(a, grp)).venue], [null, null]);

  // -- a match proposal: the venue is the community's venue, whatever the request says
  const prop = { startsAt: '2027-07-01T20:00', capacity: 2, note: 'מביאים כדורים', courtNo: '3', level: '3.5' };
  assert.equal((await x.req('POST', `/api/chat/${conv}/games`, prop)).status, 404);
  let gm = (await a.ok('POST', `/api/chat/${conv}/games`, { ...prop, courtId: 'c_padeltime' })).game;
  assert.deepEqual([gm.court.id, gm.court.name, gm.startsAt, gm.courtNo, gm.level, gm.state, gm.left, gm.organizer.name], [aceTlv.id, 'Ace Padel Club', Date.UTC(2027, 6, 1, 17, 0), '3', '3.5', 'open', 1, 'עומר']);
  await x.ok('POST', `/api/venues/${aceTlv.id}/join`);
  // the last place, asked for by two members at the same moment
  for (let round = 0; round < 5; round++) {
    const res = await Promise.all([b.req('POST', `/api/games/${gm.id}/join`), x.req('POST', `/api/games/${gm.id}/join`)]);
    assert.deepEqual(res.map((r) => r.status).sort(), [200, 409], `round ${round}`);
    const winner = res[0].status === 200 ? b : x;
    const card = (await a.ok('GET', `/api/chat/${conv}/messages?after=999999999&gsince=0`)).games.find((k: any) => k.id === gm.id);
    assert.deepEqual([card.state, card.left, card.players.length], ['full', 0, 2]);
    assert.equal((await winner.ok('POST', `/api/games/${gm.id}/leave`)).game.state, 'open', 'withdrawing reopens the proposal');
  }
  const sys = (await a.ok('GET', `/api/chat/${conv}/messages`)).messages.filter((k: any) => k.kind === 'system' && k.body === 'game_full');
  assert.equal(sys.length, 5, 'the chat is told once each time the proposal fills up');
  assert.equal((await b.req('PATCH', `/api/games/${gm.id}`, prop)).data.error, 'not_organizer');
  gm = (await a.ok('PATCH', `/api/games/${gm.id}`, { ...prop, capacity: 4, courtNo: null, level: 'מתחילים', courtId: 'c_padeltime' })).game;
  assert.deepEqual([gm.capacity, gm.courtNo, gm.level, gm.court.id], [4, null, 'מתחילים', aceTlv.id]);
  await b.ok('POST', `/api/games/${gm.id}/join`);
  // leaving the community gives the place back and ends access; joining again is allowed
  await b.ok('POST', `/api/venues/${aceTlv.id}/leave`);
  assert.equal((await b.req('GET', `/api/chat/${conv}/messages`)).status, 404);
  assert.equal(await convIn(b, conv), undefined);
  assert.equal((await a.ok('GET', `/api/chat/${conv}/messages?after=999999999&gsince=0`)).games.find((k: any) => k.id === gm.id).players.length, 1);
  await b.ok('POST', `/api/venues/${aceTlv.id}/join`);
  assert.equal((await b.ok('GET', `/api/chat/${conv}/messages`)).messages.length > 0, true);
  const cancelled = (await a.ok('POST', `/api/games/${gm.id}/cancel`)).game;
  assert.deepEqual([cancelled.state, cancelled.status], ['cancelled', 'cancelled']);
  assert.equal((await b.req('POST', `/api/games/${gm.id}/join`)).data.error, 'game_cancelled');
  assert.ok((await b.ok('GET', `/api/chat/${conv}/messages`)).messages.some((k: any) => k.kind === 'system' && k.body === 'game_cancelled'), 'a cancellation is announced');

  // -- reports of a wrong detail, corrections, moderation, closure
  assert.equal((await b.req('POST', `/api/venues/${aceTlv.id}/report`, { field: 'nonsense' })).status, 400);
  await b.ok('POST', `/api/venues/${aceTlv.id}/report`, { field: 'phone', note: 'המספר מנותק' });
  await b.ok('POST', `/api/venues/${aceTlv.id}/report`, { field: 'phone', note: 'המספר הוחלף' });
  q = await adminQueue(admin);
  assert.deepEqual(q.reports.map((r: any) => [r.court_id, r.field, r.note]), [[aceTlv.id, 'phone', 'המספר הוחלף']], 'one open report per member and field');
  const msgs0 = (await a.ok('GET', `/api/chat/${conv}/messages`)).messages.length;
  await admin.ok('PATCH', `/api/admin/venues/${aceTlv.id}`, { phone: '03-555-0199', name: 'Ace Padel TLV', source: 'venue' });
  await admin.ok('POST', `/api/admin/venue-reports/${q.reports[0].id}/resolve`);
  const fixed = await a.ok('GET', `/api/chat/${conv}`);
  assert.deepEqual([fixed.title, fixed.venue.name, fixed.venue.phoneHref, fixed.venue.details.phone.source], ['Ace Padel TLV', 'Ace Padel TLV', 'tel:035550199', 'venue']);
  assert.equal((await a.ok('GET', `/api/chat/${conv}/messages`)).messages.length, msgs0, 'a correction leaves the chat history alone');
  assert.deepEqual(await find(a, 'q=ace%20padel%20club'), ['Ace Padel Club|חיפה'], 'the search follows the corrected name');
  assert.equal((await adminQueue(admin)).reports.length, 0);
  await admin.ok('PATCH', `/api/admin/venues/${aceTlv.id}`, { phone: null });
  assert.deepEqual([(await a.ok('GET', `/api/venues/${aceTlv.id}`)).venue.phoneHref, (await a.ok('GET', `/api/venues/${aceTlv.id}`)).venue.details.phone], [null, undefined], 'a removed detail takes its action away');
  // a removed member cannot read, write or come back
  const bad = (await x.ok('POST', `/api/chat/${conv}/messages`, { body: 'ספאם' })).id;
  await admin.ok('DELETE', `/api/admin/messages/${bad}`);
  assert.ok(!(await a.ok('GET', `/api/chat/${conv}/messages`)).messages.some((k: any) => k.body === 'ספאם'));
  await admin.ok('POST', `/api/admin/venues/${aceTlv.id}/remove-member`, { username: (await x.ok('GET', '/api/me')).username });
  assert.equal((await x.req('GET', `/api/chat/${conv}/messages`)).status, 404);
  assert.equal((await x.req('POST', `/api/venues/${aceTlv.id}/join`)).data.error, 'removed_from_community');
  assert.equal((await x.ok('GET', `/api/venues/${aceTlv.id}`)).venue.community.banned, true);
  // a blocked member's messages are hidden from the one who blocked them, as in any group
  await a.ok('POST', '/api/blocks', { username: bn });
  await b.ok('POST', `/api/chat/${conv}/messages`, { body: 'הודעה ממי שנחסם' });
  assert.equal((await a.ok('GET', `/api/chat/${conv}/messages`)).messages.find((k: any) => k.author.username === bn && k.kind === 'text')?.hidden, true);
  await a.ok('DELETE', `/api/blocks/${bn}`);
  // a verified closure: the venue and its history stay, nothing new is written
  await admin.ok('POST', `/api/admin/venues/${aceTlv.id}/close`);
  assert.equal((await a.req('POST', `/api/chat/${conv}/messages`, { body: 'x' })).data.error, 'venue_closed');
  assert.equal((await a.req('POST', `/api/chat/${conv}/games`, prop)).data.error, 'venue_closed');
  assert.ok((await a.ok('GET', `/api/chat/${conv}/messages`)).messages.length >= msgs0);
  assert.deepEqual([(await a.ok('GET', `/api/chat/${conv}`)).venue.closed, (await a.ok('GET', '/api/venues?q=tlv')).venues[0].closed], [true, true]);
  await admin.ok('POST', `/api/admin/venues/${aceTlv.id}/reopen`);
  await a.ok('POST', `/api/chat/${conv}/messages`, { body: 'חזרנו' });
  void an;

  assert.deepEqual({ osm: svc.provider.osm, google: svc.provider.google }, before, 'browsing, searching, chatting, proposing a match and editing venues sent no provider request');
});
