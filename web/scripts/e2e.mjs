// End-to-end check against a running deployment (local or remote): upload a real video in parts,
// wait for processing, select players, wait for the report. Usage:
//   node scripts/e2e.mjs BASE_URL VIDEO_PATH [mode] [--me=ID --partner=ID,ID] [--detach] [--resume=VIDEO_ID:COOKIE] [--confirm=START-END,...]
// --detach exits right after the upload completes and prints a --resume token, to prove that
// processing continues with no client connected.
import { openSync, readSync, statSync, closeSync } from 'node:fs';
import { basename } from 'node:path';

const [base, file, modeArg] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const flags = Object.fromEntries(process.argv.slice(2).filter((a) => a.startsWith('--')).map((a) => { const i = a.indexOf('='); return i < 0 ? [a.slice(2), ''] : [a.slice(2, i), a.slice(i + 1)]; }));
if (!base) { console.error('usage: node scripts/e2e.mjs BASE_URL VIDEO_PATH [mode]'); process.exit(2); }
const mode = modeArg ?? 'open';
let cookie = '';

async function call(method, path, body, raw) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(cookie ? { cookie } : {}), ...(raw ? { 'content-length': String(raw.length) } : body ? { 'content-type': 'application/json' } : {}), origin: base },
    body: raw ?? (body ? JSON.stringify(body) : undefined),
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
  return data;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s]`, ...a);

let videoId;
if (flags.resume) {
  const i = flags.resume.indexOf(':');
  videoId = flags.resume.slice(0, i);
  cookie = flags.resume.slice(i + 1);
} else {
  await call('GET', '/api/session');
  const size = statSync(file).size;
  const created = await call('POST', '/api/videos', { filename: basename(file), size, contentType: 'video/mp4', mode, focus: [], level: 'beginner' });
  videoId = created.videoId;
  log('created', videoId, `${created.parts} part(s)`);
  const fd = openSync(file, 'r');
  for (let n = 1; n <= created.parts; n++) {
    const len = Math.min(created.partSize, size - (n - 1) * created.partSize);
    const buf = Buffer.alloc(len);
    readSync(fd, buf, 0, len, (n - 1) * created.partSize);
    await call('PUT', `/api/videos/${videoId}/parts/${n}`, null, buf);
  }
  closeSync(fd);
  log('upload state', JSON.stringify(await call('GET', `/api/videos/${videoId}/upload`)));
  log('complete', JSON.stringify(await call('POST', `/api/videos/${videoId}/complete`)));
  console.log(`resume token (local test session, treat as a password): --resume=${videoId}:${cookie}`);
  if ('detach' in flags) process.exit(0);
}

let last = '';
for (;;) {
  const d = await call('GET', `/api/videos/${videoId}`);
  const line = `${d.video.status} ${d.job?.status ?? ''} ${d.job?.stage ?? ''} ${Math.round((d.job?.progress ?? 0) * 100)}%`;
  if (line !== last) { log(line); last = line; }
  if (d.video.status === 'failed') throw new Error(`failed: ${d.video.statusDetail}`);
  if (d.video.status === 'needs_identity') {
    const sel = await call('GET', `/api/videos/${videoId}/selection`);
    log('tracks', sel.tracks.map((t) => `${t.id}:${t.side}:${t.start.toFixed(0)}-${t.end.toFixed(0)}s:on=${t.on_court_frac}`).join(' '));
    const ids = (s) => (s ? s.split(',').map(Number) : []);
    let me = ids(flags.me), partner = ids(flags.partner);
    if (!me.length) {
      // default: the two longest on-court tracks on the near side
      const near = sel.tracks.filter((t) => t.side === 'near' && t.on_court_frac >= 0.5).sort((a, b) => b.n - a.n);
      if (!sel.tracks.length) { log('no people were tracked in this video: nothing to select, stopping here'); console.log(`videoId=${videoId}`); break; }
      me = near[0] ? [near[0].id] : [sel.tracks[0].id];
      partner = near[1] ? [near[1].id] : [];
    }
    const used = new Set([...me, ...partner]);
    const far = sel.tracks.filter((t) => t.side === 'far' && t.on_court_frac >= 0.5 && !used.has(t.id)).sort((a, b) => b.n - a.n);
    const identity = { me, partner, opp1: far[0] ? [far[0].id] : [], opp2: far[1] ? [far[1].id] : [] };
    log('identity', JSON.stringify(identity));
    await call('POST', `/api/videos/${videoId}/identity`, identity);
  }
  if (d.video.status === 'ready' && d.report?.current) {
    const r = d.report.data;
    log('REPORT rev', d.report.rev, '| points', d.points.map((p) => `${p.start_s}-${p.end_s}:${p.status}`).join(' '));
    for (const f of r.findings) console.log(`  - [${f.kind}/${f.confidence}] ${f.title}  (${f.evidence.start}-${f.evidence.end}s)`);
    console.log('  limitations:', r.limitations.length, '| coverage:', JSON.stringify(r.coverage.points));
    const urls = await call('GET', `/api/videos/${videoId}/media-urls?names=playback.mp4`);
    const head = await fetch(base + urls.urls['playback.mp4'], { headers: { range: 'bytes=0-99' } });
    log('playback range request ->', head.status, head.headers.get('content-range'));
    const unsigned = await fetch(`${base}/media/${videoId}/playback.mp4`);
    log('playback without signature ->', unsigned.status);
    // --confirm=START-END[,START-END]: do what the point editor does (set boundaries + confirm) and wait for the recomputed report
    if (flags.confirm && !flags._confirmed) {
      log('needsConfirmation =', r.needsConfirmation, '| findings before confirmation:', r.findings.length);
      const points = flags.confirm.split(',').map((x) => { const [a, b] = x.split('-').map(Number); return { start: a, end: b, confirmed: true }; });
      const res = await call('PUT', `/api/videos/${videoId}/points`, { points });
      log('confirmed points', JSON.stringify(points.map((p) => [p.start, p.end])), 'changed', res.changed.length);
      flags._confirmed = String(d.report.rev);
      continue;
    }
    if (flags._confirmed && d.report.rev <= Number(flags._confirmed)) { await sleep(2000); continue; }
    if (flags._confirmed) log('report recomputed after confirmation: rev', d.report.rev, '| needsConfirmation =', r.needsConfirmation, '| sources', d.points.map((p) => p.source).join(','));
    console.log(`videoId=${videoId}`);
    break;
  }
  await sleep(3000);
}
