// Live check of the optional Gemini wording step. Sends ONE synthetic finding (generated from the
// test fixture — no user footage, no real report) and then repeats the call with an invalid key to
// confirm the built-in text is kept. The key is read from .dev.vars and never printed.
//   npx tsx scripts/gemini-check.ts [he|en]
import { readFileSync } from 'node:fs';
import { analyzePoint, buildReport } from '../src/shared/coach/engine';
import type { Report } from '../src/shared/coach/types';
import { polishReport } from '../src/worker/llm';
import { IDENTITY, makeInput } from '../test/fixture';

const vars = Object.fromEntries(readFileSync('.dev.vars', 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
const key = vars.GEMINI_API_KEY;
if (!key || key.startsWith('your-')) { console.error('GEMINI_API_KEY is not set in web/.dev.vars'); process.exit(2); }

const locale = (process.argv[2] === 'en' ? 'en' : 'he') as 'he' | 'en';
const input = makeInput(['staggered']);
const spec = { id: 'p0', idx: 0, start: 0.5, end: 14, confirmed: true };
const opts = { mode: 'open' as const, level: 'beginner' as const, focus: [], locale };
const full = buildReport({ videoId: 'v_synthetic', rev: 1, input, opts, points: [{ spec, analysis: analyzePoint(input, IDENTITY, spec, opts, 'v_synthetic'), failed: false }] });
const report: Report = { ...full, findings: full.findings.slice(0, 1) };
const f0 = report.findings[0];

let status = 0, sentBytes = 0;
const spy: typeof fetch = async (u, i) => {
  sentBytes = String(i?.body ?? '').length;
  const r = await fetch(u, i);
  status = r.status;
  return r;
};

console.log('--- live call, valid key');
const t0 = Date.now();
const out = await polishReport({ GEMINI_API_KEY: key, GEMINI_MODEL: process.env.GEMINI_MODEL || vars.GEMINI_MODEL }, report, spy);
console.log(`http ${status}, ${Date.now() - t0} ms, request ${sentBytes} bytes, polished=${!!out.engine.llm}`);
for (const k of ['title', 'interpretation', 'action'] as const) {
  console.log(`\n[${k}] before: ${f0[k]}`);
  console.log(`[${k}] after:  ${out.findings[0][k]}`);
}
const { title, interpretation, action, ...restOut } = out.findings[0];
const { title: _a, interpretation: _b, action: _c, ...restIn } = f0;
console.log('\nnon-text fields unchanged:', JSON.stringify(restOut) === JSON.stringify(restIn));

console.log('\n--- live call, invalid key');
status = 0;
const bad = await polishReport({ GEMINI_API_KEY: 'invalid-key-for-fallback-check' }, report, spy);
console.log(`http ${status}, fallback kept built-in text: ${JSON.stringify(bad) === JSON.stringify(report)}, polished=${!!bad.engine.llm}`);
process.exit(status >= 400 && JSON.stringify(bad) === JSON.stringify(report) ? 0 : 1);
