// Dev tool: the report exactly as the Worker builds it after an upload, with no manual step.
// Usage: npx tsx scripts/auto-report.ts INPUT.json [me-slot partner-slot] [locale]
//   no slots: the general report. Slots are the player slots of the input ("near1 near2", "far2 far1", ...).
import { readFileSync } from 'node:fs';
import { analyzePoint, buildReport } from '../src/shared/coach/engine';
import { specOf } from '../src/worker/jobs';
import { identityFromSlots } from '../src/shared/coach/players';
import type { AnalysisInput } from '../src/shared/coach/types';

const input = JSON.parse(readFileSync(process.argv[2], 'utf8')) as AnalysisInput;
const [me, partner] = [process.argv[3], process.argv[4]];
const locale = (process.argv[5] ?? 'he') as 'he' | 'en';
const identity = me && partner ? identityFromSlots(input.players ?? [], me, partner) : null;
const opts = { mode: 'open' as const, level: 'beginner' as const, locale, focus: [] };
const specs = input.points.map((p, i) => specOf({ AUTO_CONFIRM_POINTS: undefined } as never,
  { id: `p${i + 1}`, idx: i, start_s: p.start, end_s: p.end, source: 'auto', play_json: JSON.stringify((p as { play?: unknown }).play ?? null) }));
const analyses = specs.map((s) => analyzePoint(input, identity, s, opts, 'video'));
const r = buildReport({ videoId: 'video', rev: 1, input, opts, points: specs.map((spec, i) => ({ spec, analysis: analyses[i] })), general: !identity });
console.log(JSON.stringify({
  identity, headline: r.headline, summary: r.summary, featured: r.featured,
  timeline: r.timeline?.map((x) => `${x.start}-${x.end} ${x.state}`).join(' | '),
  points: r.points.map((p) => `${p.start}-${p.end} ${p.status} auto=${p.auto} partial=${p.partial} findings=${p.findingCount}`),
  findings: r.findings.map((f) => ({ type: f.type, kind: f.kind, team: f.team, t: `${f.start}-${f.end}`, watch: f.evidence, title: f.title, moments: f.moments.map((m) => m.text), interpretation: f.interpretation, action: f.action, drill: f.drill, alt: f.alternative, conf: f.confidence })),
  strengths: r.strengths.map((s) => s.title), priorities: r.priorities.map((p) => p.title),
}, null, 1));
