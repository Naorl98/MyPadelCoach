// End-to-end check of the highlight reel against a running LOCAL deployment: two fresh accounts, real clips
// uploaded as reel sources, automatic creation, one changed excerpt, publish, what the second account can and
// cannot fetch, block, unpublish. Sign-in codes are read from the local outbox table.
//   node scripts/e2e-reel.mjs http://127.0.0.1:5173 CLIP [CLIP ...] [--keep]
// --keep leaves the reel published at the end (for a look in the browser); the accounts are printed.
import { execFileSync } from 'node:child_process';
import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { basename } from 'node:path';

const args = process.argv.slice(2);
const [base, ...clips] = args.filter((a) => !a.startsWith('--'));
const keep = args.includes('--keep');
if (!base || !clips.length) { console.error('usage: node scripts/e2e-reel.mjs BASE_URL CLIP [CLIP ...] [--keep]'); process.exit(2); }
const PW = 'Reel-e2e-2026!x';
const t0 = Date.now();
const log = (...a) => console.log(`[${((Date.now() - t0) / 1000).toFixed(0).padStart(4)}s]`, ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (ok, what) => { if (!ok) failed++; log(ok ? 'ok  ' : 'FAIL', what); };

class Client {
  cookie = '';
  async raw(method, path, body, bytes, headers = {}) {
    const res = await fetch(path.startsWith('http') ? path : base + path, {
      method,
      headers: { ...(this.cookie ? { cookie: this.cookie } : {}), ...(bytes ? { 'content-length': String(bytes.length) } : body ? { 'content-type': 'application/json' } : {}), origin: base, ...headers },
      body: bytes ?? (body ? JSON.stringify(body) : undefined),
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    return res;
  }
  async ok(method, path, body, bytes) {
    const res = await this.raw(method, path, body, bytes);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`${method} ${path} -> ${res.status} ${JSON.stringify(data)}`);
    return data;
  }
  /** Status of a media URL; the body is drained. */
  async media(url, range) {
    const res = await this.raw('GET', url, undefined, undefined, range ? { range } : {});
    const n = (await res.arrayBuffer()).byteLength;
    return { status: res.status, bytes: n, type: res.headers.get('content-type') };
  }
}

function localCode(email) {
  const out = execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'my-padel-coach', '--local', '--json', '--command', `SELECT body FROM outbox WHERE recipient = '${email}' ORDER BY id DESC LIMIT 1`], { encoding: 'utf8' });
  const body = JSON.parse(out.slice(out.indexOf('[')))[0].results[0]?.body ?? '';
  return /(?<!\d)(\d{6})(?!\d)/.exec(body)?.[1];
}
async function account(name) {
  const c = new Client();
  const tag = Math.random().toString(36).slice(2, 8);
  const email = `reel${tag}@example.test`;
  await c.ok('POST', '/api/auth/register', { email, password: PW, fullName: `${name}${tag}`, age: 30, gender: 'female', hand: 'right' });
  const who = await c.ok('POST', '/api/auth/code', { code: localCode(email) });
  return { c, email, username: who.username };
}
async function upload(c, file) {
  const size = statSync(file).size;
  const type = /\.mov$/i.test(file) ? 'video/quicktime' : 'video/mp4';
  const s = await c.ok('POST', '/api/reel/sources/upload', { filename: basename(file), size, contentType: type });
  const fd = openSync(file, 'r');
  for (let n = 1; n <= s.parts; n++) {
    const buf = Buffer.alloc(Math.min(s.partSize, size - (n - 1) * s.partSize));
    readSync(fd, buf, 0, buf.length, (n - 1) * s.partSize);
    await c.ok('PUT', `/api/reel/sources/${s.id}/parts/${n}`, undefined, buf);
  }
  closeSync(fd);
  await c.ok('POST', `/api/reel/sources/${s.id}/complete`);
  return s.id;
}
async function waitReady(c, label) {
  const seen = new Set();
  for (let i = 0; i < 400; i++) {
    const { reel } = await c.ok('GET', '/api/reel');
    if (!seen.has(reel.status)) { seen.add(reel.status); log(`${label}: ${reel.status}${reel.statusDetail ? ` (${reel.statusDetail})` : ''}`); }
    if (reel.status === 'ready' || reel.status === 'failed') return reel;
    await sleep(3000);
  }
  throw new Error('render did not finish');
}

const owner = await account('Owner');
const viewer = await account('Viewer');
log(`owner @${owner.username} (${owner.email}), viewer @${viewer.username} (${viewer.email}), password ${PW}`);

for (const f of clips) { await upload(owner.c, f); log(`uploaded ${basename(f)} (${(statSync(f).size / 1e6).toFixed(1)} MB)`); }
let { reel } = await owner.c.ok('POST', '/api/reel/render', { auto: true });
check(['queued', 'rendering'].includes(reel.status), `draft saved before dispatch, status ${reel.status}`);
reel = await waitReady(owner.c, 'first render');
check(reel.status === 'ready' && !!reel.draft, 'first draft is ready');
log(`draft ${reel.draft.duration}s ${reel.draft.width}x${reel.draft.height}; excerpts: ${reel.segments.map((g) => `${reel.sources.find((s) => s.id === g.sourceId)?.title} ${g.start}-${g.end}${g.uncertain ? ' (uncertain)' : ''} [${g.why}]`).join(' | ')}`);
check(reel.draft.width === 720 && reel.draft.height === 1280, 'vertical 9:16 output');
check(reel.sources.every((s) => s.duration > 0), 'every source was read');
const first = reel.draft;
check((await owner.c.media(first.posterUrl)).status === 200, 'owner fetches the draft poster');
const part = await owner.c.media(first.videoUrl, 'bytes=0-65535');
check(part.status === 206 && part.bytes === 65536, 'owner seeks in the draft (range request)');
// Media links are signed, expire after an hour and are handed only to the account they were made for (a native
// video player cannot send a session header). A link the server did not issue is refused.
const tamper = (u) => u.replace(/(sig|s|signature)=([\w-]{4})/, (_, k, v) => `${k}=${v.split('').reverse().join('') === v ? 'AbCd' : v.split('').reverse().join('')}`);
check((await viewer.c.media(tamper(first.videoUrl))).status === 403, 'a draft link with a changed signature is refused');
check((await viewer.c.media(first.videoUrl.replace('/a/', '/u_xxxxxxxx/'))).status === 403, 'a draft link rewritten for another audience is refused');
check((await viewer.c.ok('GET', `/api/users/${owner.username}`)).reel == null, 'nothing on the profile before publishing');

// change one excerpt: half a second off the first one, and regenerate
const edited = reel.segments.map((g, i) => ({ sourceId: g.sourceId, start: i === 0 ? +(g.start + 0.5).toFixed(2) : g.start, end: g.end }));
({ reel } = await owner.c.ok('POST', '/api/reel/render', { segments: edited, mute: false }));
check(!!reel.draft && reel.draft.token === first.token && reel.draft.stale, 'the previous draft stays playable, marked stale, while the new one renders');
reel = await waitReady(owner.c, 'second render');
check(reel.status === 'ready' && reel.draft.token !== first.token && !reel.draft.stale, 'the edited draft replaced the first');
check(Math.abs(reel.segments[0].start - edited[0].start) < 0.05, 'the changed excerpt is the one rendered');

const refused = await owner.c.raw('POST', '/api/reel/publish', { token: reel.draft.token });
check(refused.status === 400, 'publishing without confirming the right to share is refused');
({ reel } = await owner.c.ok('POST', '/api/reel/publish', { confirmRights: true, token: reel.draft.token }));
check(!!reel.published, 'published');
let prof = await viewer.c.ok('GET', `/api/users/${owner.username}`);
check(!!prof.reel, 'the viewer sees the reel on the profile');
const pub = prof.reel;
check((await viewer.c.media(pub.posterUrl)).status === 200, 'viewer: poster');
const seek = await viewer.c.media(pub.videoUrl, 'bytes=100000-165535');
check(seek.status === 206 && seek.type?.startsWith('video/'), 'viewer: playback with seeking');
check((await viewer.c.media(pub.videoUrl.replace(/\/u_[a-z0-9]+\//, '/a/'))).status === 403, 'the viewer\'s link cannot be rewritten into an owner link');
check(JSON.stringify(prof).includes('/reels/') === false && !JSON.stringify(prof).includes('sourceId'), 'the profile answer names no source or storage path');
check((await viewer.c.raw('GET', '/api/reel')).ok && (await viewer.c.ok('GET', '/api/reel')).reel == null, 'the viewer has no access to the owner\'s draft through the API');

await owner.c.ok('POST', '/api/blocks', { username: viewer.username });
check((await viewer.c.media(pub.videoUrl)).status >= 400 && (await viewer.c.media(pub.posterUrl)).status >= 400, 'after a block the URLs issued earlier stop working');
await owner.c.ok('DELETE', `/api/blocks/${viewer.username}`);
check((await viewer.c.media(pub.posterUrl)).status === 200, 'unblocked: access is back');

({ reel } = await owner.c.ok('POST', '/api/reel/unpublish'));
check(!reel.published && !!reel.draft, 'unpublished; the draft stays with the owner');
check((await viewer.c.media(pub.videoUrl)).status >= 400, 'after unpublishing the viewer\'s earlier URL stops working');
check((await viewer.c.ok('GET', `/api/users/${owner.username}`)).reel == null, 'the profile shows no reel');
if (keep) { await owner.c.ok('POST', '/api/reel/publish', { confirmRights: true, token: reel.draft.token }); log('left published for the browser check'); }
log(failed ? `${failed} check(s) FAILED` : 'all checks passed');
process.exit(failed ? 1 : 0);
