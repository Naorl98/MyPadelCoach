import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzePoint, buildReport } from '../src/shared/coach/engine';
import { validateFinding } from '../src/shared/coach/schema';
import type { AnalysisOptions, Finding, PointSpec } from '../src/shared/coach/types';
import { existsSync, readFileSync } from 'node:fs';
import { GAP, IDENTITY, makeInput, makeWideClipLike, POINT_LEN, Scenario, WIDE } from './fixture';
import { LANDMARKS, solveCalibration } from '../src/shared/court';
import { projectRows, withManualHeader } from '../src/worker/calibration';
import { S } from '../src/shared/coach/text';

const opts = (mode: AnalysisOptions['mode'], locale: 'he' | 'en' = 'en'): AnalysisOptions => ({ mode, level: 'beginner', focus: [], locale });
const spec = (i: number): PointSpec => ({ id: `p${i}`, idx: i, start: i * (POINT_LEN + GAP) + 0.5, end: i * (POINT_LEN + GAP) + POINT_LEN, confirmed: true });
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
  assert.equal(c.analyzed + c.partial + c.skipped + c.failed + c.unconfirmed, scen.length);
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

// ---- active-play gate (regression for the wide sample clip: a ball being collected was coached as tactics) ----
const types = (a: { findings: Finding[] }) => a.findings.map((f) => f.type);

test('play gate: an automatic proposal that nobody confirmed yields no tactical findings, and the report asks for confirmation', () => {
  const input = makeInput(['staggered']);
  for (const mode of ['bad', 'good', 'open', 'match'] as const) {
    const s = { ...spec(0), confirmed: false };
    const a = analyzePoint(input, IDENTITY, s, opts(mode), 'v');
    assert.equal(a.status, 'unconfirmed');
    assert.deepEqual(a.findings, []);
    assert.deepEqual(a.observations, [], 'nothing measured is presented for an unconfirmed interval');
    const r = buildReport({ videoId: 'v', rev: 1, input, opts: opts(mode), points: [{ spec: s, analysis: a }] });
    assert.equal(r.needsConfirmation, true);
    assert.equal(r.findings.length + r.priorities.length + r.patterns.length + r.strengths.length, 0);
    assert.equal(r.coverage.points.unconfirmed, 1);
    assert.equal(r.coverage.points.analyzed + r.coverage.points.partial, 0);
    assert.match(r.headline, /review the proposed/i);
    assert.ok(r.summary.some((x) => /confirm/i.test(x)));
    assert.ok(!r.summary.some((x) => /No positioning pattern|no observation met/i.test(x)), 'does not claim the play was examined');
  }
});

test('wide clip sequence: the audio proposal (ball collection + serve) produces zero tactical findings until confirmed', () => {
  const input = makeWideClipLike();
  const s = { id: 'p1', idx: 0, ...WIDE.proposal, confirmed: false };
  assert.deepEqual(types(analyzePoint(input, IDENTITY, s, opts('bad'), 'v')), []);
  // the positions themselves would trigger the old findings: this is what the gate prevents
  const ungated = analyzePoint(input, IDENTITY, { ...s, confirmed: true }, opts('bad'), 'v');
  assert.ok(types(ungated).includes('staggered_advance'), `fixture reproduces the false positive when the pause is treated as play: ${types(ungated)}`);
});

test('wide clip sequence: with the exchange confirmed, only the exchange is analysed; the pause and the bench walk yield nothing', () => {
  const input = makeWideClipLike();
  const s = { id: 'p1', idx: 0, ...WIDE.exchange, confirmed: true };
  for (const mode of ['bad', 'good', 'open'] as const) {
    const a = analyzePoint(input, IDENTITY, s, opts(mode), 'v');
    for (const f of a.findings) {
      assert.ok(f.start >= s.start - 0.11 && f.end <= s.end + 0.11, `${f.type} [${f.start}, ${f.end}] is outside the confirmed exchange`);
      for (const m of f.moments) assert.ok(m.t >= s.start - 0.11 && m.t <= s.end + 0.11, `${f.type} cites ${m.t}s, outside the exchange`);
    }
    for (const o of a.observations) assert.ok(o.start >= s.start - 0.11 && o.end <= s.end + 0.11, `observation ${o.type} outside the exchange`);
    // the partner is out of frame during the exchange and "me" stands still: nothing supportable, so empty is right
    assert.deepEqual(types(a), [], mode);
    assert.equal(a.status, 'partial');
    const r = buildReport({ videoId: 'v', rev: 1, input, opts: opts(mode), points: [{ spec: s, analysis: a }] });
    assert.equal(r.needsConfirmation, false);
    assert.equal(r.findings.length, 0);
    assert.ok(r.limitations.some((l) => /Pair-coordination analysis unavailable/.test(l)), 'the report says why it is empty');
  }
});

test('wide clip sequence: a mixed report counts unconfirmed intervals separately and never as analysed', () => {
  const input = makeWideClipLike();
  const pts = [
    { id: 'p1', idx: 0, start: 0.5, end: 18.5, confirmed: false },
    { id: 'p2', idx: 1, ...WIDE.exchange, confirmed: true },
    { id: 'p3', idx: 2, ...WIDE.benchWalk, confirmed: false },
  ];
  const points = pts.map((s) => ({ spec: s, analysis: analyzePoint(input, IDENTITY, s, opts('match'), 'v') }));
  const r = buildReport({ videoId: 'v', rev: 1, input, opts: opts('match'), points });
  assert.equal(r.findings.length, 0, 'ball collection and the walk to the bench produce no coaching');
  assert.deepEqual(r.coverage.points, { analyzed: 0, partial: 1, skipped: 0, failed: 0, unconfirmed: 2 });
  assert.equal(r.needsConfirmation, true);
  assert.deepEqual(r.points.map((p) => p.confirmed), [false, true, false]);
});

// Local only: the same checks on the real tracking output of the wide clip, when it exists on this machine.
// The data is derived from private footage and is never committed.
const REAL = new URL('../../media-service/work/orig/analysis_input.json', import.meta.url);
test('wide clip, real tracking data (local only): gate holds and the confirmed exchange yields an empty report', { skip: !existsSync(REAL) }, () => {
  const input = JSON.parse(readFileSync(REAL, 'utf8'));
  const id = { me: [2], partner: [1, 11], opp1: [4], opp2: [3] };
  for (const p of input.points) assert.deepEqual(types(analyzePoint(input, id, { id: 'p', idx: 0, start: p.start, end: p.end, confirmed: false }, opts('bad'), 'v')), []);
  const ex = analyzePoint(input, id, { id: 'p', idx: 0, ...WIDE.exchange, confirmed: true }, opts('bad'), 'v');
  assert.deepEqual(types(ex), []);
  assert.equal(ex.status, 'partial');
});

// ---- switching the selected player ---------------------------------------------------------------

test('switching user and partner: pair findings keep their type and time, and the text names the right player', () => {
  const input = makeInput(['staggered']);
  const asMe = analyzePoint(input, IDENTITY, spec(0), opts('match'), 'v');
  const swapped = { ...IDENTITY, me: IDENTITY.partner, partner: IDENTITY.me };
  const asPartner = analyzePoint(input, swapped, spec(0), opts('match'), 'v');
  const pair = (a: typeof asMe) => a.findings.filter((f) => f.roles.includes('partner')).map((f) => `${f.type}@${f.start}-${f.end}`).sort();
  assert.ok(pair(asMe).length > 0);
  assert.deepEqual(pair(asPartner), pair(asMe), 'the same pair events are found whoever is selected');
  const a = asMe.findings.find((f) => f.type === 'staggered_advance')!, b = asPartner.findings.find((f) => f.type === 'staggered_advance')!;
  assert.notEqual(a.title, b.title, 'the title says who advanced: you, or your partner');
  assert.match(a.title, /^You /);
  assert.match(b.title, /partner/i);
  assert.notEqual(a.moments[0].text, b.moments[0].text);
  // observations about a single player follow the selection
  const who = (x: typeof asMe) => x.observations.filter((o) => o.type === 'advance').map((o) => `${o.roles[0]}@${o.start}`).sort();
  assert.deepEqual(who(asPartner), who(asMe).map((s) => (s.startsWith('me@') ? s.replace('me@', 'partner@') : s.replace('partner@', 'me@'))).sort());
});

test('switching to the other pair analyses that pair, not the previous one', () => {
  const input = makeInput(['staggered']);
  const other = { me: IDENTITY.opp1, partner: IDENTITY.opp2, opp1: IDENTITY.me, opp2: IDENTITY.partner };
  const mine = analyzePoint(input, IDENTITY, spec(0), opts('match'), 'v');
  const theirs = analyzePoint(input, other, spec(0), opts('match'), 'v');
  assert.notEqual(theirs.side, mine.side);
  assert.ok(!theirs.findings.some((f) => f.type === 'staggered_advance'), 'the solo advance belongs to the first pair');
});

test('empty report: when the court was not calibrated the summary gives that reason, not "nothing met the threshold"', () => {
  const input = makeInput(['staggered'], { calibrated: false });
  for (const locale of ['he', 'en'] as const) {
    const a = analyzePoint(input, IDENTITY, spec(0), opts('open', locale), 'v');
    assert.equal(a.status, 'skipped');
    const r = buildReport({ videoId: 'v', rev: 1, input, opts: opts('open', locale), points: [{ spec: spec(0), analysis: a }] });
    assert.equal(r.findings.length, 0);
    const text = r.summary.join(' ');
    assert.match(text, locale === 'he' ? /לכייל את המגרש/ : /could not be calibrated/);
    assert.doesNotMatch(text, /evidence threshold|סף הראיות/);
    assert.match(r.headline, locale === 'he' ? /לא נותחו/ : /not analyzed/);
  }
});

test('empty report: a measured point without findings says so, with the limiting reason, and no "0 findings" headline', () => {
  const input = makeInput(['static_back'], { dropPartner: true });
  const a = analyzePoint(input, IDENTITY, spec(0), opts('open', 'he'), 'v');
  const r = buildReport({ videoId: 'v', rev: 1, input, opts: opts('open', 'he'), points: [{ spec: spec(0), analysis: a }] });
  if (r.findings.length === 0) {
    assert.match(r.summary.join(' '), /סף הראיות/);
    assert.doesNotMatch(r.headline, /0/);
    if (a.statusReason) assert.ok(r.summary.includes(a.statusReason));
  }
});

test('manual court marking: stored tracks are re-measured, both views of the pair agree, and the report says how the court was mapped', () => {
  // the fixture picture shows court point (X, Y) at pixel (100 + 70 X, 60 + 22 Y); the media service found no court
  const raw = makeInput(['staggered'], { calibrated: false });
  const marks = ['fs_l', 'fs_c', 'fs_r', 'net_c', 'ns_l', 'ns_c', 'ns_r'].map((id) => { const l = LANDMARKS.find((x) => x.id === id)!; return { id, x: 100 + 70 * l.x, y: 60 + 22 * l.y }; });
  const s = solveCalibration(raw.video.width, raw.video.height, marks);
  assert.equal(s.ok, true);
  const manual = [{ start: 0, end: raw.video.duration, t: 4, w: raw.video.width, h: raw.video.height, k1: s.model!.k1, H: s.model!.H, points: marks, check: s.check!, support: s.support!, savedAt: 0 }];
  const header = withManualHeader(raw, manual);
  const input = { ...header, tracks: raw.tracks.map((tr) => ({ ...tr, frames: projectRows(manual, tr.frames) })) };
  assert.equal(raw.tracks[0].frames[0][6], null, 'the stored rows are left as they were');
  const before = analyzePoint(raw, IDENTITY, spec(0), opts('open', 'he'), 'v');
  assert.equal(before.status, 'skipped');
  const mine = analyzePoint(input, IDENTITY, spec(0), opts('open', 'he'), 'v');
  const theirs = analyzePoint(input, { ...IDENTITY, me: IDENTITY.partner, partner: IDENTITY.me }, spec(0), opts('open', 'he'), 'v');
  assert.equal(mine.status, 'analyzed');
  const stag = (a: typeof mine) => a.findings.filter((f) => f.type === 'staggered_advance').map((f) => [f.start, f.end]);
  assert.equal(stag(mine).length, 1);
  assert.deepEqual(stag(theirs), stag(mine), 'the shared observation has the same time from either player');
  const report = buildReport({ videoId: 'v', rev: 2, input: { ...header, tracks: [] }, opts: opts('open', 'he'), points: [{ spec: spec(0), analysis: mine, failed: false }] });
  assert.ok(report.limitations.some((l) => l.includes('סומן ידנית') && l.includes('7 נקודות')), report.limitations.join(' | '));
  assert.ok(!report.limitations.includes(S('he').limitations.noCalibration));
});

// --- rules tightened after reviewing the red-court clip against its footage ---
function shaped(y: Record<number, (u: number) => number>) {
  const input = makeInput(['static_back']);
  for (const tr of input.tracks) if (y[tr.id]) for (const r of tr.frames) r[7] = y[tr.id](r[0]);
  return input;
}
const ramp = (from: number, to: number, t0: number, t1: number) => (u: number) => (u <= t0 ? from : u >= t1 ? to : from + ((to - from) * (u - t0)) / (t1 - t0));

test('start formation: a pair that stands one-up one-back from the first second (serve, return) is not told someone "went to the net alone"', () => {
  const a = analyzePoint(shaped({ 1: () => 17, 2: () => 12.5 }), IDENTITY, spec(0), opts('open'), 'v_test');
  assert.ok(a.observations.some((o) => o.type === 'depth_gap'), 'the gap itself is still observed');
  // split for the whole point is worth saying, as what it is: standing apart. Nobody is said to have gone up.
  const st = a.findings.filter((f) => f.type === 'staggered_advance');
  assert.equal(st.length, 1);
  assert.ok(st[0].moments.every((m) => m.phase !== 'before'), 'no advance is claimed');
  assert.doesNotMatch(st[0].title, /alone|advanced|moved up/i);
  // the formation itself, closed within two seconds, is not reported at all
  const closed = analyzePoint(shaped({ 1: () => 17, 2: ramp(12.5, 16.8, 1.2, 1.9) }), IDENTITY, spec(0), opts('open'), 'v_test');
  assert.deepEqual(closed.findings.filter((f) => f.type === 'staggered_advance'), []);
});

test('retreat: the movement ends when the player stops, the finding is a retreat (not an advance), and it says where the partner stayed', () => {
  const input = shaped({ 1: ramp(13, 17, 3, 5), 2: () => 12 });
  const a = analyzePoint(input, IDENTITY, spec(0), opts('open'), 'v_test');
  const r = a.observations.find((o) => o.type === 'retreat' && o.roles[0] === 'me');
  assert.ok(r, 'retreat observed');
  assert.ok(r.start >= 2.5 && r.end <= 6, `retreat [${r.start}, ${r.end}] must not include the seconds spent standing afterwards`);
  assert.ok((r.values.duration_s as number) <= 3);
  const types = a.findings.map((f) => f.type);
  assert.ok(types.includes('retreat_alone'), String(types));
  assert.ok(!types.includes('staggered_advance'), 'nobody advanced');
  assert.match(a.findings.find((f) => f.type === 'retreat_alone')!.moments.map((m) => m.text).join(' '), /your partner stayed at ~2 m/);
});

test('overlapping fragments of one player: the more confident detection is used, so a shadow box does not create a movement', () => {
  const input = shaped({ 1: () => 16, 2: () => 16 });
  const ghost = input.tracks[0].frames.filter((r) => r[0] >= 4 && r[0] <= 6).map((r) => { const g = [...r] as typeof r; g[5] = 0.3; g[7] = 11; return g; });
  input.tracks.push({ ...input.tracks[0], id: 5, start: 4, end: 6, n: ghost.length, frames: ghost });
  const a = analyzePoint(input, { ...IDENTITY, me: [1, 5] }, spec(0), opts('open'), 'v_test');
  assert.deepEqual(a.observations.filter((o) => (o.type === 'advance' || o.type === 'retreat') && o.roles[0] === 'me'), []);
});

test('minimum durations are real durations: both at the net for 1.4 s does not pass the 1.5 s minimum', () => {
  const input = shaped({ 1: () => 12, 2: () => 12.5 });
  const short: PointSpec = { id: 'p0', idx: 0, start: 0, end: 1.4, confirmed: true };
  assert.deepEqual(analyzePoint(input, IDENTITY, short, opts('open'), 'v_test').findings, []);
  assert.ok(analyzePoint(input, IDENTITY, { ...short, end: 3 }, opts('open'), 'v_test').findings.some((f) => f.type === 'net_pair'));
});

// ---------------------------------------------------------------------------------------------------
// Automatic flow: a report without a selected player, and asking for confirmation only when it matters

test('general report: no player selected -> observations about the pairs, no personal advice', () => {
  const input = makeInput(['staggered', 'together']);
  const points = [0, 1].map((i) => ({ spec: spec(i), analysis: analyzePoint(input, null, spec(i), opts('points', 'he'), 'v_test'), failed: false }));
  const report = buildReport({ videoId: 'v_test', rev: 1, input, opts: opts('points', 'he'), points, general: true });
  assert.equal(report.general, true);
  assert.ok(report.findings.length > 0, 'the staggered point yields a pair observation');
  for (const f of report.findings) {
    assert.equal(f.kind, 'context');
    assert.ok(f.team === 'near' || f.team === 'far');
    assert.ok(f.type.startsWith('team_'), f.type);
    assert.equal(f.drill, null, 'no drill without knowing who the user is');
    // nothing addressed to "you": the reader was not identified
    assert.ok(!/התקדמת|נשארת|את\/ה|השותף\/ה|שניכם|ביניכם/.test([f.title, f.interpretation, ...f.moments.map((m) => m.text)].join(' ')), allText(f));
    assert.ok(f.missingEvidence.includes(S('he').general.noIdentity));
  }
  // the staggered point: the near pair is split in depth; the far pair stands level and yields nothing
  const gap = points[0].analysis.findings.find((f) => f.type === 'team_depth_gap');
  assert.ok(gap && gap.team === 'near', 'depth gap of the near pair');
  assert.ok(!points[0].analysis.findings.some((f) => f.team === 'far'));
  // individual movements are never claimed without identity
  assert.ok(!points.flatMap((p) => p.analysis.findings).some((f) => /advance|retreat/.test(f.type)));
  assert.equal(report.priorities.length + report.patterns.length + report.strengths.length, 0, 'priorities and patterns are personal coaching');
  assert.ok(report.summary.includes(S('he').general.intro));
});

test('general report: an unconfirmed interval still yields nothing tactical', () => {
  const input = makeInput(['staggered']);
  const u: PointSpec = { ...spec(0), confirmed: false };
  const a = analyzePoint(input, null, u, opts('open', 'he'), 'v_test');
  assert.equal(a.status, 'unconfirmed');
  assert.equal(a.findings.length + a.observations.length, 0);
  assert.ok((a.potential ?? 0) > 0, 'but it is known that confirming would add something');
});

test('confirmation is requested only when it would change the report', () => {
  // an interval with something to say if it is play: the user is asked
  const busy = makeInput(['staggered']);
  const u0: PointSpec = { ...spec(0), confirmed: false };
  const a0 = analyzePoint(busy, IDENTITY, u0, opts('open', 'he'), 'v_test');
  assert.equal(a0.findings.length, 0, 'the would-be findings are counted, never returned');
  assert.ok(a0.potential! > 0);
  const r0 = buildReport({ videoId: 'v', rev: 1, input: busy, opts: opts('open', 'he'), points: [{ spec: u0, analysis: a0 }] });
  assert.equal(r0.needsConfirmation, true);
  assert.equal(r0.headline, S('he').headlineConfirm);
  // an interval where everybody stands still: confirming it would add nothing, so the user is not sent to mark it
  const quiet = makeInput(['static_back']);
  const a1 = analyzePoint(quiet, IDENTITY, u0, opts('open', 'he'), 'v_test');
  assert.equal(a1.status, 'unconfirmed');
  assert.equal(a1.potential, 0);
  const r1 = buildReport({ videoId: 'v', rev: 1, input: quiet, opts: opts('open', 'he'), points: [{ spec: u0, analysis: a1 }] });
  assert.equal(r1.needsConfirmation, false);
  assert.ok(r1.summary.includes(S('he').confirmNotNeeded));
  assert.equal(r1.findings.length, 0);
  assert.ok(r1.sections!.find((s) => s.key === 'play')!.lines.some((l) => l.includes('אין כרגע משהו שעומד בסף הראיות')));
});

test('sections: the report says what was measured and what is missing, beside the findings', () => {
  // no calibration: nothing metric is claimed and the reason is stated in the court and player sections
  const input = makeInput(['staggered'], { calibrated: false });
  const a = analyzePoint(input, IDENTITY, spec(0), opts('open', 'he'), 'v_test');
  const r = buildReport({ videoId: 'v', rev: 1, input, opts: opts('open', 'he'), points: [{ spec: spec(0), analysis: a }] });
  const by = Object.fromEntries(r.sections!.map((s) => [s.key, s]));
  assert.deepEqual(r.sections!.map((s) => s.key), ['court', 'players', 'play', 'ball']);
  assert.equal(by.court.status, 'missing');
  assert.ok(by.court.lines.includes(S('he').sections.courtNone));
  assert.equal(by.players.status, 'missing');
  assert.ok(by.players.lines.some((l) => l.includes('4')), 'what WAS measured without a court: how many people were detected');
  assert.equal(by.play.status, 'ok');
  assert.equal(by.ball.status, 'missing');
  assert.equal(r.findings.length, 0, 'no metric finding without a calibration');
  assert.ok(!r.sections!.flatMap((s) => s.lines).some((l) => /\d+(\.\d+)?\s*מ'/.test(l) && !l.includes('4.5')), 'no distances are stated');

  // automatic calibration with its hold-out check, partner out of frame: partial, with the numbers
  const part = makeInput(['staggered'], { dropPartner: true });
  part.calibrations[0].calibration = { valid: true, visible_y_range: [0, 18], method: 'auto_model', line_support: 0.95, reproj_err_px: 1, check: { n: 2, maxHoldOutM: 0.4 } };
  const b = analyzePoint(part, IDENTITY, spec(0), opts('open', 'he'), 'v_test');
  const r2 = buildReport({ videoId: 'v', rev: 1, input: part, opts: opts('open', 'he'), points: [{ spec: spec(0), analysis: b }] });
  const by2 = Object.fromEntries(r2.sections!.map((s) => [s.key, s]));
  assert.equal(by2.court.status, 'ok');
  assert.ok(by2.court.lines[0].includes('2') && by2.court.lines[0].includes('0.4'), by2.court.lines[0]);
  assert.ok(by2.court.lines.some((l) => l.includes('2')), 'the unseen strip by the near glass is stated');
  assert.equal(by2.players.status, 'partial', 'the partner was not measured most of the time');
  assert.ok(!b.findings.some((f) => f.roles.includes('partner')), 'no pair finding when the partner position is unknown');
});

test('a staggered pair is described as "at the net" only when the forward player got within 3.5 m of it', () => {
  const { points } = run(['staggered', 'together', 'staggered'], 'points');
  let seen = 0;
  for (const p of points) for (const f of p.analysis.findings.filter((x: Finding) => x.type === 'staggered_advance')) {
    const gap = p.analysis.observations.find((o: any) => o.type === 'depth_gap' && f.observationIds.includes(o.id))!;
    const d = gap.values.forward_min_d_m as number;
    const saysNet = /net/i.test(f.title);
    assert.equal(saysNet, d <= 3.5, `${f.title} (forward player ${d} m from the net)`);
    // both distances are stated, so the claim can be checked against the picture
    assert.ok(f.moments.some((m: any) => m.text.includes(`~${d} m from the net`)), JSON.stringify(f.moments));
    seen++;
  }
  assert.ok(seen > 0);
});
