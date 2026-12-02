// Bundle the SPA with esbuild into dist/client (served by the Worker's static assets binding).
import { build, context } from 'esbuild';
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

const watch = process.argv.includes('--watch');
const out = 'dist/client';
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/assets`, { recursive: true });
if (existsSync('public')) cpSync('public', out, { recursive: true }); // self-hosted fonts

// Legal drafts are kept as Markdown in docs/legal and served as static files under /legal/.
const legalSrc = '../docs/legal';
if (existsSync(legalSrc)) {
  const docs = readdirSync(legalSrc).filter((f) => f.toLowerCase().endsWith('.md') && f.toLowerCase() !== 'readme.md');
  if (docs.length) mkdirSync(`${out}/legal`, { recursive: true });
  for (const f of docs) copyFileSync(`${legalSrc}/${f}`, `${out}/legal/${f}`);
}

const opts = {
  entryPoints: { app: 'src/client/main.tsx' },
  bundle: true,
  external: ['/fonts/*'],
  format: 'esm',
  splitting: true, // the 360° viewer is a separate file, fetched when a buyer opens it
  chunkNames: 'chunk-[name]-[hash]',
  target: ['safari15', 'es2020'],
  jsx: 'automatic',
  minify: !watch,
  sourcemap: watch,
  outdir: `${out}/assets`,
  define: { 'process.env.NODE_ENV': watch ? '"development"' : '"production"' },
  logLevel: 'info',
};

function writeHtml() {
  // content hash in the query string so a new deploy is never served from a stale cache
  const v = (f) => createHash('sha256').update(readFileSync(`${out}/assets/${f}`)).digest('hex').slice(0, 10);
  const html = readFileSync('index.html', 'utf8')
    .replace('<script type="module" src="/src/client/main.tsx"></script>', `<script type="module" src="/assets/app.js?v=${v('app.js')}"></script>`)
    .replace('</head>', `  <link rel="stylesheet" href="/assets/app.css?v=${v('app.css')}" />\n  </head>`);
  writeFileSync(`${out}/index.html`, html);
}

if (watch) {
  const ctx = await context({ ...opts, plugins: [{ name: 'html', setup: (b) => b.onEnd((r) => { if (!r.errors.length) writeHtml(); }) }] });
  await ctx.watch();
} else {
  await build(opts);
  writeHtml();
}
