// The automatic report: what may be said about an exchange nobody confirmed by hand, the featured exchange,
// the timeline, and two choices instead of sorting track ids.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzePoint, AUTO_VALIDATED, buildReport, farSideChecked } from '../src/shared/coach/engine';
import { identityFromSlots, partnerOf, specOf } from '../src/shared/coach/players';
import type { AnalysisInput, AnalysisOptions, PlayEvidence, PlayerSlot, PointSpec } from '../src/shared/coach/types';
import { GAP, IDENTITY, makeInput, POINT_LEN } from './fixture';
import { pickableTracks } from '../src/client/slots';

const opts: AnalysisOptions = { mode: 'open', level: 'beginner', focus: [], locale: 'en' };
const row = (i: number, play: Partial<PlayEvidence> | null, source = 'auto') => ({
  id: `p${i}`, idx: i, start_s: i * (POINT_LEN + GAP) + 0.5, end_s: i * (POINT_LEN + GAP) + POINT_LEN, source,
  play_json: play ? JSON.stringify({ impacts: 6, both_sides: 0, reason: null, ...play }) : null,
});
const supported: Partial<PlayEvidence> = { v: 2, status: 'supported', partial: null };
const report = (input: AnalysisInput, specs: PointSpec[], identity = IDENTITY as typeof IDENTITY | null) => {
  const points = specs.map((spec) => ({ spec, analysis: analyzePoint(input, identity, spec, opts, 'v') }));
  return { points, report: buildReport({ videoId: 'v', rev: 1, input, opts, points, general: !identity }) };
};

test('a supported exchange is play without a person; the operator switch stays out of it', () => {
  const s = specOf({}, row(0, supported));
  assert.equal(s.confirmed, true);
  assert.equal(s.auto, true);
  assert.equal(specOf({}, row(0, { v: 2, status: 'uncertain' })).confirmed, false);
  assert.equal(specOf({}, row(0, { status: 'corroborated' })).confirmed, false, 'v1 evidence needs AUTO_CONFIRM_POINTS');
  assert.equal(specOf({ AUTO_CONFIRM_POINTS: 'on' }, row(0, { status: 'corroborated' })).confirmed, true);
  const user = specOf({}, row(0, null, 'user'));
  assert.equal(user.confirmed, true);
  assert.equal(user.auto, false);
});

test('an automatic exchange yields only the checked categories; a person confirming it lifts the limit', () => {
  const input = makeInput(['staggered']);
  const auto = analyzePoint(input, IDENTITY, specOf({}, row(0, supported)), opts, 'v');
  const manual = analyzePoint(input, IDENTITY, specOf({}, row(0, null, 'user')), opts, 'v');
  assert.ok(auto.findings.length > 0, 'the staggered fixture must give feedback with no manual step');
  for (const f of auto.findings) assert.ok(AUTO_VALIDATED.has(f.type), `${f.type} is not a checked category`);
  assert.ok(manual.findings.length >= auto.findings.length);
});

test('far-side findings need a court fit that passed its hold-out check', () => {
  const input = makeInput(['staggered']);
  assert.equal(farSideChecked(input), input.calibrations[0].calibration!.method === 'auto_model');
  const far = { me: IDENTITY.opp1, partner: IDENTITY.opp2, opp1: IDENTITY.me, opp2: IDENTITY.partner };
  for (const c of input.calibrations) if (c.calibration) c.calibration.method = 'auto';
  const unchecked = analyzePoint(input, far, specOf({}, row(0, supported)), opts, 'v');
  assert.equal(unchecked.findings.length, 0);
  for (const c of input.calibrations) if (c.calibration) c.calibration.method = 'auto_model';
  assert.equal(farSideChecked(input), true);
});

test('the last supported exchange is featured; an uncertain stretch after it is said, not asked for', () => {
  const input = makeInput(['together', 'staggered', 'together']);
  const specs = [specOf({}, row(0, supported)), specOf({}, row(1, supported)), specOf({}, row(2, { v: 2, status: 'uncertain', reason: 'few_hits' }))];
  const { report: r } = report(input, specs);
  assert.equal(r.featured?.pointId, 'p1');
  assert.equal(r.featured?.reason, 'later_uncertain');
  assert.equal(r.summary[0], r.featured?.note);
  assert.equal(r.needsConfirmation, false, 'reviewing an uncertain stretch is optional');
  assert.deepEqual(r.timeline!.filter((x) => x.state !== 'pause').map((x) => x.state), ['play', 'play', 'uncertain']);
  assert.equal(r.timeline![0].start, 0);
  assert.equal(r.timeline!.at(-1)!.end, input.video.duration);
  for (let i = 1; i < r.timeline!.length; i++) assert.ok(r.timeline![i].start >= r.timeline![i - 1].end - 1e-6, 'timeline is chronological and does not overlap');
  assert.equal(r.points.find((p) => p.pointId === 'p2')!.status, 'unconfirmed');
});

test('an exchange cut off by the end of the file says so; one cut at the start too', () => {
  const input = makeInput(['staggered']);
  const end = report(input, [specOf({}, row(0, { ...supported, partial: 'end' }))]).report;
  assert.equal(end.featured?.reason, 'cut_off');
  const start = report(input, [specOf({}, row(0, { ...supported, partial: 'start' }))]).report;
  assert.equal(start.featured?.partial, 'start');
  assert.match(start.featured!.note, /middle of this exchange/);
});

test('no exchange found: a clear statement, no featured exchange, no invented point', () => {
  const input = makeInput(['staggered']);
  const r = buildReport({ videoId: 'v', rev: 1, input, opts, points: [], general: true });
  assert.equal(r.featured, null);
  assert.equal(r.findings.length, 0);
  assert.match(r.headline, /No exchange was found/);
  assert.deepEqual(r.timeline, [{ start: 0, end: input.video.duration, state: 'pause', inferred: true }]);
  assert.equal(r.needsConfirmation, false);
  const silent = buildReport({ videoId: 'v', rev: 1, input: { ...input, audio: { has_audio: false, onsets: [] } }, opts, points: [], general: true });
  assert.ok(silent.summary.some((x) => /no sound/.test(x)), 'a silent file is named as the reason');
  assert.match(silent.headline, /no sound/);
  assert.deepEqual(silent.timeline, [], 'without sound the clip is not called a pause');
});

test('a silent file: the stretch the camera followed is offered as uncertain, with the reason, and never analyzed', () => {
  const base = makeInput(['staggered']);
  const input = { ...base, audio: { has_audio: false, onsets: [] } };
  const spec = specOf({}, row(0, { v: 2, status: 'uncertain', reason: 'no_sound', impacts: 0 }));
  assert.equal(spec.confirmed, false);
  const { report: r } = report(input, [spec], null);
  assert.equal(r.featured, null);
  assert.equal(r.findings.length, 0);
  assert.equal(r.needsConfirmation, false);
  assert.match(r.headline, /no sound/);
  assert.ok(r.summary.some((x) => /camera followed the ball/.test(x) && /does not confirm play/.test(x)));
  assert.deepEqual(r.timeline!.map((x) => x.state), ['uncertain']);
  const play = r.sections!.find((s) => s.key === 'play')!;
  assert.ok(!r.summary.some((x) => /sounded like play/.test(x)));
  assert.ok(play.lines.some((x) => /no sound/.test(x)) && !play.lines.some((x) => /hits were heard/.test(x)));
});

test('reports built before these fields existed still satisfy the type (old clients and old reports)', () => {
  const input = makeInput(['staggered']);
  const spec: PointSpec = { id: 'p0', idx: 0, start: 0.5, end: POINT_LEN, confirmed: true };
  const { report: r } = report(input, [spec]);
  assert.ok(r.findings.length > 0, 'a point confirmed by a person is analysed in full, as before');
  assert.equal(r.points[0].auto, false);
});

test('two choices give four roles for every point of view; a missing player is not replaced', () => {
  const players: PlayerSlot[] = [
    { slot: 'near1', side: 'near', tracks: [1, 9], seconds: 30 }, { slot: 'near2', side: 'near', tracks: [2], seconds: 20 },
    { slot: 'far1', side: 'far', tracks: [3], seconds: 30 }, { slot: 'far2', side: 'far', tracks: [4, 7], seconds: 25 },
  ];
  assert.deepEqual(identityFromSlots(players, 'near1', 'near2'), { me: [1, 9], partner: [2], opp1: [3], opp2: [4, 7] });
  assert.deepEqual(identityFromSlots(players, 'near2', 'near1'), { me: [2], partner: [1, 9], opp1: [3], opp2: [4, 7] });
  assert.deepEqual(identityFromSlots(players, 'far1', 'far2'), { me: [3], partner: [4, 7], opp1: [1, 9], opp2: [2] });
  assert.deepEqual(identityFromSlots(players, 'far2', 'far1'), { me: [4, 7], partner: [3], opp1: [1, 9], opp2: [2] });
  assert.equal(partnerOf(players, 'far2'), 'far1');
  const three = players.slice(0, 3);
  assert.equal(partnerOf(three, 'far1'), null);
  assert.deepEqual(identityFromSlots(three, 'far1', null), { me: [3], partner: [], opp1: [1, 9], opp2: [2] });
});

test('the same evidence gives the general and the personal report', () => {
  const input = makeInput(['staggered']);
  const specs = [specOf({}, row(0, supported))];
  const general = report(input, specs, null).report, personal = report(input, specs).report;
  assert.equal(general.general, true);
  assert.deepEqual(general.timeline, personal.timeline);
  assert.equal(general.featured?.pointId, personal.featured?.pointId);
  assert.equal(general.priorities.length, 0);
});

test('manual picker: other courts are left out; an old video with no court still lists everyone', () => {
  const tr = (id: number, member: boolean | null | undefined, on: number) => ({ id, start: 0, end: 10, member, on_court_frac: on });
  assert.deepEqual(pickableTracks([tr(1, true, 1), tr(2, false, 0), tr(3, null, 0.5)]).map((x) => x.id), [1, 3]);
  assert.deepEqual(pickableTracks([tr(1, undefined, 0.9), tr(2, undefined, 0.1)]).map((x) => x.id), [1]);
  assert.deepEqual(pickableTracks([tr(1, undefined, 0), tr(2, undefined, 0)]).map((x) => x.id), [1, 2]);
  assert.deepEqual(pickableTracks([{ ...tr(1, true, 1), end: 1 }]), []);
});

// ---- regressions from the clips that found the point and returned no coaching (Dec 2026) ----------------
/** One 14 s point; `y(id, t)` overrides a player's court depth (net at 10; near pair above it, far pair below). */
const scripted = (y: (id: number, t: number) => number | null, o: Parameters<typeof makeInput>[1] = {}) => {
  const input = makeInput(['static_back'], o);
  for (const c of input.calibrations) if (c.calibration) c.calibration.method = 'auto_model';
  for (const tr of input.tracks) for (const r of tr.frames) { const v = y(tr.id, r[0]); if (v !== null) r[7] = v; }
  return input;
};

test('a pair still split two seconds into the exchange is reported; the serve formation alone is not', () => {
  // as filmed: one far player 2.4 m from the net, the other 5.9 m, from before the first hit until 2.4 s after it
  const split = (until: number) => scripted((id, t) => (id === 3 ? 7.6 : id === 4 ? (t < until ? 4.1 : 7.4) : null));
  const spec = specOf({}, row(0, supported));
  const { report: r } = report(split(2.9), [spec], null);
  const f = r.findings.find((x) => x.type === 'team_depth_gap');
  assert.ok(f, 'the split that outlasts the opening must reach the report');
  assert.equal(f.team, 'far');
  assert.ok(Math.abs(f.start - 0.5) < 0.2 && f.end > 2.5 && f.end < 3.2, `${f.start}-${f.end}`);
  assert.ok(f.evidence.start <= f.start && f.evidence.end >= f.end, 'the finding opens the moment it is about');
  assert.equal(f.confidence, 'low', 'under three seconds it is a moment to check, not a verdict');
  assert.equal(r.featured?.pointId, 'p0');
  // closed inside the first two seconds: the formation, nothing to say
  assert.equal(report(split(1.9), [spec], null).report.findings.filter((x) => x.type === 'team_depth_gap').length, 0);
  // the same evidence from the point of view of the player who stayed back
  const mine = analyzePoint(split(2.9), { me: [4], partner: [3], opp1: [1], opp2: [2] }, spec, opts, 'v');
  assert.ok(mine.findings.some((x) => x.type === 'staggered_advance'));
});

test('standing mid-court is reported for one player alone, with the partner out of the picture', () => {
  const stay = scripted((id, t) => (id === 1 ? (t >= 2 && t <= 9 ? 15.2 : 17) : null), { dropPartner: true });
  const spec = specOf({}, row(0, supported));
  const personal = analyzePoint(stay, IDENTITY, spec, opts, 'v');
  const f = personal.findings.find((x) => x.type === 'mid_court_stay');
  assert.ok(f, 'own position is enough');
  assert.ok(Math.abs(f.start - 2) < 0.4 && Math.abs(f.end - 9) < 0.4, `${f.start}-${f.end}`);
  assert.match(f.moments[0].text, /5\.2 m/);
  assert.ok(f.action.length > 20 && f.drill, 'a practical adjustment comes with it');
  assert.ok(personal.statusReason, 'and the report still says the pair could not be measured');
  const { report: g } = report(stay, [spec], null);
  const team = g.findings.find((x) => x.type === 'team_mid_court');
  assert.ok(team && team.team === 'near');
  assert.match(team.moments[0].text, /left of the picture/);
  // walking through the middle on the way to the net is not standing there
  const through = analyzePoint(makeInput(['together']), IDENTITY, spec, opts, 'v');
  assert.equal(through.findings.filter((x) => x.type === 'mid_court_stay').length, 0);
  // nobody confirmed the exchange: nothing is said about it
  assert.equal(analyzePoint(stay, IDENTITY, specOf({}, row(0, { v: 2, status: 'uncertain', reason: 'no_sound' })), opts, 'v').findings.length, 0);
});

test('a silent file whose exchange was found from the picture is analyzed, and the report says how it was found', () => {
  const input = scripted((id, t) => (id === 1 ? (t >= 2 && t <= 9 ? 15.2 : 17) : null));
  input.audio = { has_audio: false, onsets: [] };
  const seen = specOf({}, row(0, { v: 2, status: 'supported', basis: 'window', turns: 2, impacts: 0 }));
  assert.equal(seen.confirmed, true);
  const { report: r } = report(input, [seen], null);
  assert.ok(r.findings.length > 0);
  assert.equal(r.featured?.pointId, 'p0');
  const play = r.sections!.find((s) => s.key === 'play')!.lines.join(' ');
  assert.match(play, /no sound/);
  assert.doesNotMatch(play, /sound of the hits/);
  assert.notEqual(r.headline, 'The file has no sound, so exchanges cannot be found');
});
