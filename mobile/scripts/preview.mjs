// Browser preview of the app for development checks: serves the web export (npx expo export -p web) and
// forwards API and media requests to the real Worker from the same origin, so the browser's own cookie carries
// the session. This is a way to exercise screens against the backend. It is not an iPhone test.
import { createServer } from 'node:http';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { Readable } from 'node:stream';

// PREVIEW_SERVER points the preview at another Worker, for example a local one on http://127.0.0.1:5173
const SERVER = process.env.PREVIEW_SERVER ?? 'https://my-padel-coach.naorlad98.workers.dev';
const root = join(import.meta.dirname, '..', 'dist');
const port = Number(process.env.PORT ?? 5210);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.ttf': 'font/ttf', '.svg': 'image/svg+xml' };

createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  if (/^\/(api|media|pm|rm|legal)\//.test(url.pathname)) {
    const headers = {};
    for (const k of ['cookie', 'content-type', 'range', 'accept']) if (req.headers[k]) headers[k] = req.headers[k];
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req);
    try {
      const r = await fetch(SERVER + url.pathname + url.search, { method: req.method, headers, body, duplex: 'half', redirect: 'manual' });
      const out = {};
      for (const k of ['content-type', 'content-length', 'content-range', 'accept-ranges', 'cache-control']) if (r.headers.get(k)) out[k] = r.headers.get(k);
      const cookies = r.headers.getSetCookie();
      if (cookies.length) out['set-cookie'] = cookies;
      res.writeHead(r.status, out);
      if (r.body) Readable.fromWeb(r.body).pipe(res); else res.end();
    } catch { res.writeHead(502).end(); }
    return;
  }
  let file = normalize(join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root) || !existsSync(file) || statSync(file).isDirectory()) file = join(root, 'index.html');
  res.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream', 'cache-control': 'no-store' });
  createReadStream(file).pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`preview on http://127.0.0.1:${port}`));
