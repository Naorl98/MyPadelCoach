// Dev tool: run the coaching engine on an analysis_input.json file.
// Usage: npx tsx scripts/run-engine.ts INPUT.json '{"me":[2],"partner":[1],"opp1":[4],"opp2":[3]}' [mode] [level] [locale] [confirmed points "s-e,s-e"]
import { readFileSync } from 'node:fs';
import { analyzePoint, buildReport } from '../src/shared/coach/engine';
import type { AnalysisInput, Identity } from '../src/shared/coach/types';

const input = JSON.parse(readFileSync(process.argv[2], 'utf8')) as AnalysisInput;
const identity = JSON.parse(process.argv[3]) as Identity;
const mode = (process.argv[4] ?? 'open') as any, level = (process.argv[5] ?? 'beginner') as any, locale = (process.argv[6] ?? 'he') as any;
const opts = { mode, level, locale, focus: [] as any[] };
// Automatic proposals are unconfirmed, exactly as in the app. Pass confirmed play as a 7th argument: "19.4-23,40-52".
const confirmedArg = process.argv[7];
const points = confirmedArg
  ? confirmedArg.split(',').map((x, i) => { const [a, b] = x.split('-').map(Number); return { id: `p${i + 1}`, idx: i, start: a, end: b, confirmed: true }; })
  : input.points.map((p, i) => ({ id: `p${i + 1}`, idx: i, start: p.start, end: p.end, confirmed: false }));
const analyses = points.map((p) => analyzePoint(input, identity, p, opts, 'video'));
for (const a of analyses) {
  console.log(`== point ${a.pointId} ${a.start}-${a.end} status=${a.status} side=${a.side} coverage=${JSON.stringify(a.coverage)} ${a.statusReason ?? ''}`);
  for (const o of a.observations) console.log(`  obs ${o.type.padEnd(15)} ${o.start.toFixed(1)}-${o.end.toFixed(1)} ${o.roles.join(',')} ${JSON.stringify(o.values)}`);
}
const report = buildReport({ videoId: 'video', rev: 1, input, opts, points: points.map((spec, i) => ({ spec, analysis: analyses[i] })) });
console.log(JSON.stringify({ headline: report.headline, summary: report.summary, findings: report.findings.map((f) => ({ type: f.type, kind: f.kind, t: `${f.start}-${f.end}`, watch: f.evidence, title: f.title, moments: f.moments.map((m) => `${m.phase}@${m.t}: ${m.text}`), action: f.action, conf: f.confidence })), priorities: report.priorities.map((p) => p.title), coverage: report.coverage, limitations: report.limitations }, null, 1));
