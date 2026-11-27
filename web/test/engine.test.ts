import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzePoint, buildReport } from '../src/shared/coach/engine';
import { validateFinding } from '../src/shared/coach/schema';
import type { AnalysisOptions, Finding, PointSpec } from '../src/shared/coach/types';
import { GAP, IDENTITY, makeInput, POINT_LEN, Scenario } from './fixture';

const opts = (mode: AnalysisOptions['mode'], locale: 'he' | 'en' = 'en'): AnalysisOptions => ({ mode, level: 'beginner', focus: [], locale });
const spec = (i: number): PointSpec => ({ id: `p${i}`, idx: i, start: i * (POINT_LEN + GAP) + 0.5, end: i * (POINT_LEN + GAP) + POINT_LEN });
const allText = (f: Finding) => [f.title, f.interpretation, f.alternative, f.action, f.drill, ...f.moments.map((m) => m.text), ...f.missingEvidence].filter(Boolean).join(' ');

function run(scenarios: Scenario[], mode: AnalysisOptions['mode'], extra = {}) {
  const input = makeInput(scenarios, extra);
  const points = scenarios.map((_, i) => ({ spec: spec(i), analysis: analyzePoint(input, IDENTITY, spec(i), opts(mode), 'v_test'), failed: false }));
  return { input, points, report: buildReport({ videoId: 'v_test', rev: 1, input, opts: opts(mode), points }) };
}

test('timing: findings and evidence stay inside the point and the video, evidence starts first', () => {
  const { input, points } = run(['staggered', 'together', 'staggered'], 'points');
  let n = 0;
  for (const p of points) {
    for (const f of p.analysis.findings) {
      n++;
      assert.ok(f.start >= p.spec.start - 0.11 && f.end <= p.spec.end + 0.11, `finding ${f.type} [${f.start}, ${f.end}] outside point [${p.spec.start}, ${p.spec.end}]`);
      assert.ok(f.evidence.start <= f.start && f.evidence.start >= 0 && f.evidence.end <= input.video.duration);
      assert.ok(f.evidence.end > f.evidence.start, 'playable interval must be non-empty');
      for (const m of f.moments) assert.ok(m.t >= 0 && m.t <= input.video.duration);
      assert.equal(f.pointId, p.spec.id);
    }
  }
  assert.ok(n > 0, 'expected findings');
});

test('ground truth: a solo advance is reported as staggered; advancing together is not', () => {
  const { points } = run(['staggered', 'together'], 'points');
  const types = points.map((p) => p.analysis.findings.map((f) => f.type));
  assert.ok(types[0].includes('staggered_advance'), `point 0: ${types[0]}`);
  assert.ok(!types[1].includes('staggered_advance'), `point 1: ${types[1]}`);
  assert.ok(types[1].some((t) => t === 'sync_advance' || t === 'net_pair' || t === 'net_vs_deep_opponents'), `point 1: ${types[1]}`);
});

test('schema: every emitted finding validates against its observations; corrupted findings are rejected', () => {
  const { input, points } = run(['staggered'], 'open');
  const a = points[0].analysis;
  assert.ok(a.findings.length > 0);
  for (const f of a.findings) assert.deepEqual(validateFinding(f, input.video.duration, a.observations), { ok: true });
  const f = a.findings[0];
  const bad: [string, Finding][] = [
    ['end beyond video', { ...f, end: input.video.duration + 5, evidence: { ...f.evidence, end: input.video.duration + 5 } }],
    ['unknown observation', { ...f, observationIds: ['nope'] }],
    ['role without evidence', { ...f, roles: ['opp2'], observationIds: f.observationIds.filter((id) => !a.observations.find((o) => o.id === id)?.roles.includes('opp2')) }],
    ['empty action', { ...f, action: '  ' }],
    ['evidence after finding', { ...f, evidence: { start: f.start + 2, end: f.end + 2 } }],
    ['reversed interval', { ...f, start: f.end + 1 }],
    ['moment outside', { ...f, moments: [{ ...f.moments[0], t: f.end + 30 }] }],
  ];
  for (const [name, b] of bad) assert.equal(validateFinding(b, input.video.duration, a.observations).ok, false, name);
});

test('no invention: text never names shot types, outcomes or percentages', () => {
  // these cannot be measured by this pipeline, so they must never be asserted
  const banned = ['bandeja', 'vibora', 'víbora', 'smash', 'winner', 'unforced', 'בנדחה', 'ויבורה', 'סמאש', 'ווינר', '%'];
  for (const locale of ['en', 'he'] as const) {
    const input = makeInput(['staggered', 'together']);
    for (const i of [0, 1]) {
      for (const mode of ['good', 'bad', 'open'] as const) {
        const a = analyzePoint(input, IDENTITY, spec(i), opts(mode, locale), 'v');
        for (const f of a.findings) {
          const text = allText(f).toLowerCase();
          for (const w of banned) assert.ok(!text.includes(w), `"${w}" in ${locale}/${mode}: ${text}`);
        }
      }
    }
  }
});

test('modes: bad leads with an adjustment, good leads with a positive, and uncertainty is declared', () => {
  const bad = analyzePoint(makeInput(['staggered']), IDENTITY, spec(0), opts('bad'), 'v');
  const good = analyzePoint(makeInput(['together']), IDENTITY, spec(0), opts('good'), 'v');
  assert.equal(bad.findings[0].kind, 'adjustment');
  assert.equal(good.findings[0].kind, 'positive');
  for (const f of [...bad.findings, ...good.findings]) {
    if (f.kind === 'adjustment') assert.ok(f.alternative, 'adjustments carry an alternative explanation');
    assert.ok(f.missingEvidence.length > 0, 'the ball is not tracked, so missing evidence must be declared');
  }
});

test('evidence gating: no calibration -> no positional findings, and the report says why', () => {
  const { points, report } = run(['staggered'], 'open', { calibrated: false });
  assert.equal(points[0].analysis.findings.length, 0);
  assert.notEqual(points[0].analysis.status, 'analyzed');
  assert.equal(report.findings.length, 0);
  assert.ok(report.limitations.length > 0);
  assert.equal(report.coverage.points.analyzed, 0);
});

test('evidence gating: partner not tracked -> no pair-coordination conclusions', () => {
  const { points } = run(['staggered'], 'open', { dropPartner: true });
  const pairTypes = ['staggered_advance', 'same_half_open', 'sync_advance', 'net_pair', 'retreat_alone', 'retreat_together'];
  for (const f of points[0].analysis.findings) assert.ok(!pairTypes.includes(f.type), f.type);
});

test('match: patterns need repetition, carry denominators, and priorities are capped at three with clips', () => {
  const scen: Scenario[] = ['staggered', 'together', 'staggered', 'static_back', 'staggered', 'together'];
  const { report, points } = run(scen, 'match');
  const st = report.patterns.find((p) => p.type === 'staggered_advance');
  assert.ok(st, `patterns: ${report.patterns.map((p) => p.type)}`);
  assert.equal(st.occurrences, 3);
  assert.ok(st.eligible >= st.occurrences && st.eligible <= scen.length, `denominator ${st.eligible}`);
  assert.ok(report.priorities.length >= 1 && report.priorities.length <= 3);
  for (const pr of report.priorities) {
    assert.ok(pr.examples.length >= 1 && pr.action);
    for (const e of pr.examples) assert.ok(points.some((p) => p.spec.id === e.pointId && e.start >= p.spec.start - 6 && e.end <= p.spec.end + 0.2));
  }
  const c = report.coverage.points;
  assert.equal(c.analyzed + c.partial + c.skipped + c.failed, scen.length);
});

test('match: a single occurrence is not called a pattern', () => {
  const { report } = run(['staggered', 'together', 'together'], 'match');
  assert.ok(!report.patterns.some((p) => p.type === 'staggered_advance'));
  assert.ok(!report.priorities.some((p) => p.type === 'staggered_advance'));
});

test('match: a failed point is counted as failed, not silently dropped', () => {
  const input = makeInput(['staggered', 'staggered']);
  const points = [
    { spec: spec(0), analysis: analyzePoint(input, IDENTITY, spec(0), opts('match'), 'v'), failed: false },
    { spec: spec(1), analysis: null, failed: true },
  ];
  const report = buildReport({ videoId: 'v', rev: 1, input, opts: opts('match'), points });
  assert.equal(report.coverage.points.failed, 1);
  assert.equal(report.coverage.points.analyzed + report.coverage.points.partial, 1);
});

test('sampling rate: 5 Hz tracking (the full-match rate) yields the same findings and coverage as 10 Hz', () => {
  const at = (hz: number) => analyzePoint(makeInput(['staggered'], { hz }), IDENTITY, spec(0), opts('open'), 'v');
  const a10 = at(10), a5 = at(5);
  assert.ok(a5.coverage.pair > 0.95, `pair coverage at 5 Hz: ${a5.coverage.pair}`);
  assert.equal(a5.status, 'analyzed');
  assert.deepEqual(a5.findings.map((f) => f.type).sort(), a10.findings.map((f) => f.type).sort());
  for (const f of a5.findings) {
    const g = a10.findings.find((x) => x.type === f.type)!;
    assert.ok(Math.abs(f.start - g.start) <= 0.5 && Math.abs(f.end - g.end) <= 0.5, `${f.type}: ${f.start}-${f.end} vs ${g.start}-${g.end}`);
  }
});
