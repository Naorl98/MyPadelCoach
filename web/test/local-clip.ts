// Local check on real pipeline output (never committed data: reads media-service/work/<name>/analysis_input.json).
// Usage: npx tsx test/local-clip.ts <workdir-name> '<identity json>|general' '<points json: [[start,end,confirmed],...]>|auto'
import { readFileSync } from 'node:fs';
import { analyzePoint, buildReport } from '../src/shared/coach/engine';
import type { AnalysisInput, AnalysisOptions, Identity, PointSpec } from '../src/shared/coach/types';

const [name, idArg, ptArg] = process.argv.slice(2);
const input = JSON.parse(readFileSync(`../media-service/work/${name}/analysis_input.json`, 'utf8')) as AnalysisInput;
const identity = idArg === 'general' ? null : (JSON.parse(idArg) as Identity);
const pts: [number, number, boolean][] = ptArg === 'auto' ? input.points.map((p) => [p.start, p.end, false]) : JSON.parse(ptArg);
const opts: AnalysisOptions = { mode: 'points', level: 'beginner', focus: [], locale: 'he' };
const points = pts.map(([start, end, confirmed], i) => {
  const spec: PointSpec = { id: `p${i}`, idx: i, start, end, confirmed, play: (input.points[i] as { play?: PointSpec['play'] } | undefined)?.play ?? null };
  return { spec, analysis: analyzePoint(input, identity, spec, opts, 'v_local') };
});
const r = buildReport({ videoId: 'v_local', rev: 1, input, opts, points, general: !identity });
console.log('HEADLINE:', r.headline, '| needsConfirmation:', r.needsConfirmation, '| general:', r.general);
for (const s of r.summary) console.log('  summary:', s);
for (const p of points) {
  const a = p.analysis;
  console.log(`POINT ${a.start}-${a.end} status=${a.status} potential=${a.potential ?? '-'} cov=${JSON.stringify(a.coverage)} reason=${a.statusReason ?? ''}`);
  for (const o of a.observations) console.log(`    obs ${o.type} ${o.start}-${o.end} ${o.roles.join('+')} ${JSON.stringify(o.values)}`);
}
for (const f of r.findings) {
  console.log(`FINDING [${f.kind}${f.team ? ' ' + f.team : ''}] ${f.title}  evidence ${f.evidence.start}-${f.evidence.end} conf=${f.confidence}`);
  for (const m of f.moments) console.log(`    ${m.t}: ${m.text}`);
}
for (const s of r.sections ?? []) console.log(`SECTION ${s.title} [${s.status}]\n   - ${s.lines.join('\n   - ')}`);
