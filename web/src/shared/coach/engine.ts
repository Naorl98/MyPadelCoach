import { observe, resetIds } from './observe';
import { buildPairSeries, buildSeries, coverage, deriveSide, median, RoleSeries, round, teamSide } from './series';
import { fmt, pick, S, t } from './text';
import type {
  AnalysisInput, AnalysisOptions, Confidence, Finding, Focus, Identity, Observation, Pattern, PointAnalysis,
  PointSpec, Priority, Report, ReportSection, Role,
} from './types';
import { validateFinding } from './schema';

export const ENGINE_VERSION = 'coach-1.1.0';
const MIN_PAIR_COVERAGE = 0.5;
const HZ = 10;

/**
 * Analyze one interval. `identity` is null when the user has not selected themselves: the result is then a
 * general one about the two pairs (see analyzeGeneral), with no personal advice.
 */
export function analyzePoint(input: AnalysisInput, identity: Identity | null, point: PointSpec, opts: AnalysisOptions, videoId: string): PointAnalysis {
  const L = S(opts.locale);
  // No tactical feedback on an interval nobody has established as play: positions measured while someone
  // collects a ball or walks to the bench look exactly like "went to the net alone".
  if (!point.confirmed) {
    // Would confirming it change anything? Count what it would yield and keep only the count: asking a person to
    // confirm an interval is worth their time only when feedback depends on the answer.
    const whatIf = analyzeConfirmed(input, identity, { ...point, confirmed: true }, opts, videoId);
    return { ...skipped(point, point.play?.v === 2 ? L.auto.uncertain : L.limitations.unconfirmed), status: 'unconfirmed', potential: whatIf.findings.length };
  }
  const res = analyzeConfirmed(input, identity, point, opts, videoId);
  return point.auto ? autoOnly(res, point, input, L) : res;
}

/**
 * What may be said about an exchange nobody confirmed by hand. The automatic evidence establishes that a
 * rally was played; it does not make every reading of the positions safe. Only categories that were checked
 * against real footage are issued, under the conditions they were checked in (docs/analysis-decisions.md):
 *   - the depth gap between partners, and both partners at the net;
 *   - not in the first two seconds of a served point, where one-up-one-back is the formation;
 *   - on the far side of the net only when the court fit passed its own check on far landmarks. On the rebuilt
 *     view of a vertical export the far pair was placed about 2 m too close to the net (they stood on their
 *     service line and were reported "at the net"), so far-side distances from an unchecked fit are not used;
 *   - a gap shorter than three seconds is reported as something to look at, not as a mistake: it is the right
 *     shape while one partner hits an overhead from the back, and the stroke is not measured.
 * Everything else (one half left open, who moved first, retreats) still needs a person to confirm the point.
 */
export const AUTO_VALIDATED = new Set(['team_depth_gap', 'team_net_pair', 'staggered_advance', 'net_pair', 'mid_court_stay', 'team_mid_court']);
const SERVE_FORMATION_S = 2.0;
const OPENING_S = 1.0;
/**
 * One up, one back at the first hit is the serve or return formation, and stays that for two seconds. A gap that
 * is still open after them is no longer the formation: the server who stays back and the partner who stays at the
 * net are the commonest way a pair ends up split. (The latest production clip showed exactly this, 2.4 s into
 * the exchange, and the report dropped it because the gap had begun with the exchange.)
 */
export function openingFormation(gapStart: number, gapEnd: number, exchangeStart: number): boolean {
  return gapStart - exchangeStart <= OPENING_S && gapEnd - exchangeStart < SERVE_FORMATION_S;
}

const SHORT_GAP_S = 3.0;

/** Did the court fit pass a check on landmarks it was not fitted to (far service line, net top)? */
export function farSideChecked(input: AnalysisInput): boolean {
  const c = input.calibrations.find((x) => x.calibration?.valid)?.calibration;
  if (!c) return false;
  if (c.method === 'auto_model') return true; // accepted only after its hold-out check (modelfit.py)
  return c.method === 'manual' && !!c.check && c.check.n >= 2 && (c.check.maxHoldOutM ?? 9) <= 0.6;
}

function autoOnly(a: PointAnalysis, point: PointSpec, input: AnalysisInput, L: ReturnType<typeof S>): PointAnalysis {
  const cutStart = point.play?.partial === 'start' || point.play?.partial === 'both';
  const farOk = farSideChecked(input);
  let droppedFar = false;
  const findings = a.findings.filter((f) => {
    if (!AUTO_VALIDATED.has(f.type)) return false;
    const gap = /depth_gap|staggered/.test(f.type);
    // standing one-up-one-back right after the serve is the formation; a measured move up that opened the gap is not
    const movedUp = f.moments.some((m) => m.phase === 'before');
    if (gap && !cutStart && !movedUp && f.start - a.start < SERVE_FORMATION_S && f.end - a.start < SERVE_FORMATION_S) return false;
    if (!farOk && (f.team === 'far' || (!f.team && a.side === 'far'))) { droppedFar = true; return false; }
    return true;
  }).map((f) => (/depth_gap|staggered/.test(f.type) && f.end - f.start < SHORT_GAP_S
    ? { ...f, title: f.team ? f.title : L.auto.shortGapTitle, interpretation: f.team ? L.auto.shortGapInterpretationTeam : L.auto.shortGapInterpretation, alternative: L.auto.shortGapAlt,
      action: f.team ? f.action : L.auto.shortGapAction, confidence: 'low' as const }
    : f));
  const reason = droppedFar ? [a.statusReason, L.auto.farNotChecked].filter(Boolean).join(' ') : a.statusReason;
  return { ...a, findings, statusReason: reason };
}

function analyzeConfirmed(input: AnalysisInput, identity: Identity | null, point: PointSpec, opts: AnalysisOptions, videoId: string): PointAnalysis {
  if (!identity?.me?.length) return analyzeGeneral(input, point, opts, videoId);
  resetIds();
  const L = S(opts.locale);
  const start = Math.max(0, point.start), end = Math.min(input.video.duration, point.end);
  const series: Partial<Record<Role, RoleSeries>> = {};
  for (const r of ['me', 'partner', 'opp1', 'opp2'] as Role[]) if (identity[r]?.length) series[r] = buildSeries(input, identity[r], start, end, HZ, r);
  const me = series.me;
  if (!me) return skipped(point, 'no subject selected');
  const side = teamSide(me) ?? (series.partner ? teamSide(series.partner) : null);
  if (!side) {
    return { ...skipped(point, S(opts.locale).limitations.noSubjectPositions), coverage: { me: 0, partner: 0, pair: 0 } };
  }
  for (const r of ['me', 'partner'] as Role[]) if (series[r]) deriveSide(series[r]!, side);
  const oppSide = side === 'near' ? 'far' : 'near';
  for (const r of ['opp1', 'opp2'] as Role[]) if (series[r]) deriveSide(series[r]!, oppSide);

  const cMe = coverage(me), cPa = series.partner ? coverage(series.partner) : 0;
  let cPair = 0;
  if (series.partner) {
    const a = me.samples, b = series.partner.samples;
    const n = Math.min(a.length, b.length);
    let k = 0;
    for (let i = 0; i < n; i++) if (a[i].d !== null && b[i].d !== null) k++;
    cPair = n ? k / n : 0;
  }
  const pairOk = !!series.partner && cPair >= MIN_PAIR_COVERAGE;
  const obsSeries = pairOk ? series : { me: series.me, opp1: series.opp1, opp2: series.opp2 };
  const observations = observe(obsSeries, HZ, point.id);
  const onsets = input.audio.onsets.map((o) => o.t).filter((x) => x >= start && x <= end);

  const findings: Finding[] = [];
  const ctx = { input, opts, videoId, point, observations, onsets, cov: { me: cMe, partner: cPa, pair: cPair }, L, start, end };
  findings.push(...staggeredFindings(ctx));
  findings.push(...midCourtFindings(ctx));
  findings.push(...sameHalfFindings(ctx));
  findings.push(...retreatFindings(ctx));
  findings.push(...positiveFindings(ctx));

  const valid = findings.filter((f) => validateFinding(f, input.video.duration, observations).ok);
  const status: PointAnalysis['status'] = cMe < 0.3 ? 'partial' : pairOk || !series.partner ? 'analyzed' : 'partial';
  const reason = !series.partner ? t(opts.locale, L.pairUnavailable, { why: L.whyNoPartner })
    : !pairOk ? t(opts.locale, L.pairUnavailable, { why: t(opts.locale, L.whyCoverage, { pct: Math.round(cPair * 100) }) }) : null;
  return {
    pointId: point.id, start, end, status, statusReason: reason,
    coverage: { me: round(cMe, 2), partner: round(cPa, 2), pair: round(cPair, 2) },
    observations, findings: valid, side,
  };
}

/**
 * No player selected: observations about each pair that do not depend on who is who - the depth gap between
 * the two players, both on one half, both at the net. Movements of an individual ("went up alone", "retreated")
 * need a consistent identity and are not reported here.
 */
const NET_ZONE_M = 3.5; // closer to the net than this is "at the net"

function analyzeGeneral(input: AnalysisInput, point: PointSpec, opts: AnalysisOptions, videoId: string): PointAnalysis {
  resetIds();
  const L = S(opts.locale);
  const G = L.general;
  const start = Math.max(0, point.start), end = Math.min(input.video.duration, point.end);
  const onsets = input.audio.onsets.map((o) => o.t).filter((x) => x >= start && x <= end);
  const observations: Observation[] = [];
  const findings: Finding[] = [];
  let best = 0, solo = 0;
  const reasons: string[] = [];
  for (const side of ['near', 'far'] as const) {
    const [a, b] = buildPairSeries(input, side, start, end, HZ);
    // left/right is given as seen in the picture for both pairs: nobody's own perspective is known here
    deriveSide(a, 'near');
    deriveSide(b, 'near');
    let k = 0;
    for (let i = 0; i < a.samples.length; i++) if (a.samples[i].d !== null && b.samples[i].d !== null) k++;
    const cov = a.samples.length ? k / a.samples.length : 0;
    best = Math.max(best, cov);
    const team = G.team[side];
    // what one player does alone (standing mid-court) needs no partner in view; what the pair does needs both
    const pairOk = cov >= MIN_PAIR_COVERAGE;
    if (!pairOk) reasons.push(t(opts.locale, G.teamNotMeasured, { team, pct: Math.round(cov * 100) }));
    const obs = observe({ me: a, partner: b }, HZ, `${point.id}:${side}`)
      .filter((o) => o.type === 'mid_court' || (pairOk && (o.type === 'depth_gap' || o.type === 'same_half' || o.type === 'net_pair')));
    if (!obs.length) continue;
    solo = Math.max(solo, coverage(a), coverage(b));
    observations.push(...obs);
    const ctx: Ctx = { input, opts, videoId, point, observations: obs, onsets, cov: { me: cov, partner: cov, pair: cov }, L, start, end };
    for (const o of obs) {
      const dur = o.values.duration_s as number;
      const common = {
        ...base(ctx, `team_${o.type}`, 'context', ['me', 'partner'], o.start, o.end, [o]),
        id: `${point.id}:${side}:${o.type}:${Math.round(o.start * 10)}`, team: side, alternative: null as string | null,
        action: G.action, drill: null, missingEvidence: [L.ballNotTracked, G.noIdentity],
      };
      if (o.type === 'mid_court') {
        const s = o.roles[0] === 'me' ? a : b, other = o.roles[0] === 'me' ? b : a;
        const xs = (r: RoleSeries) => r.samples.filter((v) => v.t >= o.start && v.t <= o.end && v.x !== null).map((v) => v.x!);
        const mine = median(xs(s)), theirs = xs(other);
        const left = theirs.length >= 5 ? mine < median(theirs) : mine < 5;
        const d = o.values.mean_d_m as number;
        findings.push({
          ...common, roles: [o.roles[0]], title: t(opts.locale, G.midTitle, { team }),
          moments: [{ phase: 'during', t: o.start, observationId: o.id, text: t(opts.locale, G.midMoment, { who: G.player[left ? 'left' : 'right'], dur, d }) }],
          interpretation: L.midCourt.interpretation, alternative: L.midCourt.alternative, confidence: confidenceFrom(coverage(s), dur >= 5 ? 1 : 0.5),
          missingEvidence: [L.ballNotTracked], focus: ['positioning', 'recovery'], score: 0.9 + Math.min(dur, 10) / 5,
        });
      } else if (o.type === 'depth_gap') {
        // standing one-up-one-back from the first second is a serve or return formation, chosen on purpose
        if (openingFormation(o.start, o.end, start)) continue;
        const gap = o.values.max_gap_m as number;
        const fwdD = o.values.forward_min_d_m as number | undefined, backD = o.values.back_mean_d_m as number | undefined;
        const mid = fwdD !== undefined && fwdD > NET_ZONE_M;
        findings.push({
          ...common, title: t(opts.locale, mid ? G.gapTitleMid : G.gapTitle, { team }),
          moments: [{ phase: 'during', t: o.start, observationId: o.id, text: t(opts.locale, G.gapMoment, { gap, dur }) },
            ...(fwdD !== undefined && backD !== undefined ? [{ phase: 'during' as const, t: o.start, observationId: o.id, text: t(opts.locale, G.gapWhere, { f: fwdD, b: backD }) }] : [])],
          interpretation: mid ? G.gapInterpretationMid : G.gapInterpretation, alternative: G.gapAlternative, confidence: confidenceFrom(cov, gap >= 4.5 ? 1 : 0.5),
          focus: ['coordination', 'positioning'], score: 1 + Math.min(dur, 10) / 5 + (gap - 3) / 3,
        });
      } else if (o.type === 'same_half') {
        const half = G.half[o.values.half as string], open = G.half[o.values.open_half as string];
        findings.push({
          ...common, title: t(opts.locale, G.halfTitle, { team, half, open }),
          moments: [{ phase: 'during', t: o.start, observationId: o.id, text: t(opts.locale, G.halfMoment, { dur, half }) }],
          interpretation: L.sameHalf.interpretation, alternative: G.halfAlternative, confidence: confidenceFrom(cov, dur >= 2 ? 1 : 0.5),
          focus: ['coordination', 'positioning'], score: 0.9 + Math.min(dur, 6) / 4,
        });
      } else {
        findings.push({
          ...common, title: t(opts.locale, G.netTitle, { team }),
          moments: [{ phase: 'during', t: o.start, observationId: o.id, text: t(opts.locale, G.netMoment, { dur }) }],
          interpretation: G.netInterpretation, confidence: confidenceFrom(cov, 1),
          focus: ['positioning', 'coordination'], score: 0.8 + Math.min(dur, 8) / 8,
        });
      }
    }
  }
  const valid = findings.filter((f) => validateFinding(f, input.video.duration, observations).ok);
  const measured = best >= MIN_PAIR_COVERAGE || solo >= MIN_PAIR_COVERAGE;
  return {
    pointId: point.id, start, end, status: measured ? (reasons.length ? 'partial' : 'analyzed') : 'skipped',
    statusReason: reasons.length ? reasons.join(' ') : null,
    coverage: { me: 0, partner: 0, pair: round(best, 2) }, observations, findings: valid, side: null,
  };
}

function skipped(point: PointSpec, reason: string): PointAnalysis {
  return { pointId: point.id, start: point.start, end: point.end, status: 'skipped', statusReason: reason, coverage: { me: 0, partner: 0, pair: 0 }, observations: [], findings: [], side: null };
}

type Ctx = {
  input: AnalysisInput; opts: AnalysisOptions; videoId: string; point: PointSpec; observations: Observation[];
  onsets: number[]; cov: { me: number; partner: number; pair: number }; L: ReturnType<typeof S>; start: number; end: number;
};

/** Distances under 1 m are shown as "<1" (floor-position accuracy is about +-0.5 m). */
function dist(m: number): string { return m < 1 ? '<1' : `~${m}`; }

function confidenceFrom(cov: number, strength: number): Confidence {
  if (cov >= 0.8 && strength >= 1) return 'high';
  if (cov >= 0.6) return 'medium';
  return 'low';
}

/** Playable evidence: from 2 s before the start; long findings are cut to the first ~8 s (the onset is what matters). */
export const MAX_EVIDENCE_S = 10;
function evidence(ctx: Ctx, s: number, e: number) {
  const start = Math.max(ctx.start, s - 2);
  return { start: round(start, 2), end: round(Math.min(ctx.end, e + 1.5, start + MAX_EVIDENCE_S), 2) };
}

function focusBonus(ctx: Ctx, f: Focus[]) { return ctx.opts.focus.some((x) => f.includes(x)) ? 0.5 : 0; }

function base(ctx: Ctx, type: string, kind: Finding['kind'], roles: Role[], s: number, e: number, obs: Observation[]): Omit<Finding, 'title' | 'interpretation' | 'alternative' | 'action' | 'drill' | 'moments' | 'confidence' | 'missingEvidence' | 'focus' | 'score'> {
  return {
    id: `${ctx.point.id}:${type}:${Math.round(s * 10)}`, videoId: ctx.videoId, pointId: ctx.point.id, type, kind, roles,
    start: round(s, 2), end: round(e, 2), evidence: evidence(ctx, s, e), observationIds: obs.map((o) => o.id),
  };
}

function lookbackNote(ctx: Ctx, e: number): string | null {
  const n = ctx.onsets.filter((x) => x > e).length;
  if (ctx.opts.mode !== 'bad' || n < 2) return null;
  return t(ctx.opts.locale, ctx.L.lookback, { n });
}

function staggeredFindings(ctx: Ctx): Finding[] {
  const { L, opts } = ctx;
  const out: Finding[] = [];
  for (const g of ctx.observations.filter((o) => o.type === 'depth_gap')) {
    const fwd = g.values.forward as Role, back = g.values.back as Role;
    // the advance by the forward player that created (or preceded) the gap
    const adv = ctx.observations.filter((o) => o.type === 'advance' && o.roles[0] === fwd && o.start <= g.start + 1.0 && o.end >= g.start - 4).at(-1);
    const backAdvDuring = ctx.observations.find((o) => o.type === 'advance' && o.roles[0] === back && o.start >= g.start - 0.5 && o.start <= g.end);
    const fwdRetreat = ctx.observations.find((o) => o.type === 'retreat' && o.roles[0] === fwd && o.start >= g.start && o.start <= g.end + 1);
    if (!adv) {
      // Nobody was measured going up, so "went to the net alone" would be a claim the video does not support.
      // The back player moved away: that is a retreat, reported as one (see retreatFindings), not as an advance.
      const backRetreat = ctx.observations.find((o) => o.type === 'retreat' && o.roles[0] === back && o.start <= g.start + 1 && o.end >= g.start - 1);
      if (backRetreat) continue;
      // The pair stood like this when the point began: serve and return formations (server back with the partner
      // at the net, receiver back with the partner forward) are chosen on purpose and are not a positioning slip.
      if (openingFormation(g.start, g.end, ctx.start)) continue;
    }
    const moments: Finding['moments'] = [];
    if (adv) moments.push({ phase: 'before', t: adv.start, observationId: adv.id, text: t(opts.locale, fwd === 'me' ? L.staggered.momentAdvanceMe : L.staggered.momentAdvancePartner, { from: adv.values.from_m as number, to: dist(adv.values.to_m as number) }) });
    moments.push({ phase: 'during', t: g.start, observationId: g.id, text: t(opts.locale, L.staggered.momentGap, { gap: g.values.max_gap_m as number, dur: g.values.duration_s as number }) });
    // where each of them stood, so the claim can be checked against the picture
    const fwdD = g.values.forward_min_d_m as number | undefined, backD = g.values.back_mean_d_m as number | undefined;
    if (fwdD !== undefined && backD !== undefined) moments.push({ phase: 'during', t: g.start, observationId: g.id, text: t(opts.locale, L.staggered.momentWhere, { fwd: fwd === 'me' ? L.you : L.partner, back: back === 'me' ? L.you : L.partner, f: fwdD, b: backD }) });
    // "at the net" is said only of a player who got there; further back it is mid-court
    const mid = fwdD !== undefined && fwdD > NET_ZONE_M;
    if (backAdvDuring) moments.push({ phase: 'after', t: backAdvDuring.start, observationId: backAdvDuring.id, text: t(opts.locale, L.staggered.momentLate, { who: back === 'me' ? L.you : L.partner }) });
    else if (fwdRetreat) moments.push({ phase: 'after', t: fwdRetreat.start, observationId: fwdRetreat.id, text: t(opts.locale, L.staggered.momentClose, { who: fwd === 'me' ? L.you : L.partner }) });
    const dur = g.values.duration_s as number, gap = g.values.max_gap_m as number;
    const obs = [g, adv, backAdvDuring ?? fwdRetreat].filter(Boolean) as Observation[];
    const missing = [L.ballNotTracked, L.outcomeUnknown];
    const lb = lookbackNote(ctx, g.end);
    const s0 = adv ? Math.min(adv.start, g.start) : g.start;
    out.push({
      ...base(ctx, 'staggered_advance', 'adjustment', ['me', 'partner'], s0, g.end, obs),
      title: mid
        ? (!adv ? L.staggered.titleStandingMid : fwd === 'me' ? L.staggered.titleMeMid : L.staggered.titlePartnerMid)
        : (!adv ? L.staggered.titleStanding : fwd === 'me' ? L.staggered.titleMe : L.staggered.titlePartner),
      moments,
      interpretation: (mid ? L.staggered.interpretationMid : L.staggered.interpretation) + (lb ? ` ${lb}` : ''),
      alternative: L.staggered.alternative,
      action: pick(opts.level, L.staggered.actionBeginner, L.staggered.actionAdvanced),
      drill: L.staggered.drill,
      confidence: confidenceFrom(ctx.cov.pair, gap >= 4.5 ? 1 : 0.5),
      missingEvidence: missing,
      focus: ['coordination', 'positioning'],
      score: 1 + Math.min(dur, 10) / 5 + (gap - 3) / 3 + focusBonus(ctx, ['coordination', 'positioning']),
    });
  }
  return out;
}

/** The subject standing in the middle of their half. Their own floor position is all it needs: it is issued when the partner is hidden too. */
function midCourtFindings(ctx: Ctx): Finding[] {
  const { L, opts } = ctx;
  return ctx.observations.filter((o) => o.type === 'mid_court' && o.roles[0] === 'me').map((o) => {
    const dur = o.values.duration_s as number, d = o.values.mean_d_m as number;
    return {
      ...base(ctx, 'mid_court_stay', 'adjustment', ['me'], o.start, o.end, [o]),
      title: L.midCourt.title,
      moments: [{ phase: 'during', t: o.start, observationId: o.id, text: t(opts.locale, L.midCourt.moment, { dur, d }) }],
      interpretation: L.midCourt.interpretation,
      alternative: L.midCourt.alternative,
      action: pick(opts.level, L.midCourt.actionBeginner, L.midCourt.actionAdvanced),
      drill: L.midCourt.drill,
      confidence: confidenceFrom(ctx.cov.me, dur >= 5 ? 1 : 0.5),
      missingEvidence: [L.ballNotTracked],
      focus: ['positioning', 'recovery'],
      score: 0.9 + Math.min(dur, 10) / 5 + focusBonus(ctx, ['positioning', 'recovery']),
    } satisfies Finding;
  });
}

function sameHalfFindings(ctx: Ctx): Finding[] {
  const { L, opts } = ctx;
  return ctx.observations.filter((o) => o.type === 'same_half').map((o) => {
    const half = L.half[o.values.half as string], open = L.half[o.values.open_half as string];
    const lb = lookbackNote(ctx, o.end);
    const dur = o.values.duration_s as number;
    return {
      ...base(ctx, 'same_half_open', 'adjustment', ['me', 'partner'], o.start, o.end, [o]),
      title: t(opts.locale, L.sameHalf.title, { half, open }),
      moments: [{ phase: 'during', t: o.start, observationId: o.id, text: t(opts.locale, L.sameHalf.moment, { dur, half }) }],
      interpretation: L.sameHalf.interpretation + (lb ? ` ${lb}` : ''),
      alternative: L.sameHalf.alternative,
      action: pick(opts.level, L.sameHalf.actionBeginner, L.sameHalf.actionAdvanced),
      drill: L.sameHalf.drill,
      confidence: confidenceFrom(ctx.cov.pair, dur >= 2 ? 1 : 0.5),
      missingEvidence: [L.ballNotTracked],
      focus: ['coordination', 'positioning', 'recovery'],
      score: 0.9 + Math.min(dur, 6) / 4 + focusBonus(ctx, ['coordination', 'positioning', 'recovery']),
    } satisfies Finding;
  });
}

function retreatFindings(ctx: Ctx): Finding[] {
  const { L, opts } = ctx;
  const out: Finding[] = [];
  const retreats = ctx.observations.filter((o) => o.type === 'retreat');
  const used = new Set<string>();
  for (const r of retreats) {
    const who = r.roles[0];
    if ((who !== 'me' && who !== 'partner') || used.has(r.id)) continue;
    const other: Role = who === 'me' ? 'partner' : 'me';
    const together = retreats.find((x) => x.roles[0] === other && Math.abs(x.start - r.start) <= 1.0);
    if (together) {
      used.add(together.id);
      const lag = round(Math.abs(together.start - r.start), 1);
      out.push({
        ...base(ctx, 'retreat_together', 'positive', ['me', 'partner'], Math.min(r.start, together.start), Math.max(r.end, together.end), [r, together]),
        title: L.retreatTogether.title,
        moments: [{ phase: 'during', t: Math.min(r.start, together.start), observationId: r.id, text: t(opts.locale, L.retreatTogether.moment, { lag }) }],
        interpretation: L.retreatTogether.interpretation,
        alternative: null,
        action: L.retreatTogether.conditions,
        drill: null,
        confidence: confidenceFrom(ctx.cov.pair, 1),
        missingEvidence: [L.ballNotTracked],
        focus: ['coordination', 'recovery'],
        score: 0.8 + focusBonus(ctx, ['coordination', 'recovery']),
      });
      continue;
    }
    // alone: only meaningful when the partner was measured and stayed forward (pair coverage ok)
    if (ctx.cov.pair < MIN_PAIR_COVERAGE) continue;
    const gapAfter = ctx.observations.find((g) => g.type === 'depth_gap' && g.start <= r.end + 1 && g.end >= r.start && g.values.back === who);
    if (!gapAfter) continue;
    out.push({
      ...base(ctx, 'retreat_alone', 'adjustment', ['me', 'partner'], r.start, Math.max(r.end, gapAfter.end), [r, gapAfter]),
      title: who === 'me' ? L.retreatAlone.title : L.retreatAlone.titlePartner,
      moments: [
        { phase: 'during', t: r.start, observationId: r.id, text: t(opts.locale, L.retreatAlone.moment, { who: who === 'me' ? L.you : L.partner, from: r.values.from_m as number, to: dist(r.values.to_m as number), dur: r.values.duration_s as number }) },
        { phase: 'after', t: gapAfter.start, observationId: gapAfter.id, text: t(opts.locale, L.staggered.momentGap, { gap: gapAfter.values.max_gap_m as number, dur: gapAfter.values.duration_s as number }) },
        { phase: 'after', t: gapAfter.start, observationId: gapAfter.id, text: t(opts.locale, L.retreatAlone.momentOther, { who: other === 'me' ? L.you : L.partner, d: dist(gapAfter.values.forward_min_d_m as number).replace('~', '') }) },
      ],
      interpretation: L.retreatAlone.interpretation,
      alternative: L.retreatAlone.alternative,
      action: pick(opts.level, L.retreatAlone.actionBeginner, L.retreatAlone.actionAdvanced),
      drill: L.retreatAlone.drill,
      confidence: confidenceFrom(ctx.cov.pair, 0.5),
      missingEvidence: [L.ballNotTracked],
      focus: ['coordination', 'recovery'],
      score: 0.9 + focusBonus(ctx, ['coordination', 'recovery']),
    });
  }
  return out;
}

function positiveFindings(ctx: Ctx): Finding[] {
  const { L, opts } = ctx;
  const out: Finding[] = [];
  for (const o of ctx.observations.filter((x) => x.type === 'sync_advance')) {
    out.push({
      ...base(ctx, 'sync_advance', 'positive', ['me', 'partner'], o.start, o.end, [o]),
      title: L.syncAdvance.title,
      moments: [{ phase: 'during', t: o.start, observationId: o.id, text: t(opts.locale, L.syncAdvance.moment, { lag: o.values.lag_s as number, me: o.values.me_to_m as number, pa: o.values.partner_to_m as number }) }],
      interpretation: L.syncAdvance.interpretation,
      alternative: null,
      action: L.syncAdvance.conditions,
      drill: null,
      confidence: confidenceFrom(ctx.cov.pair, 1),
      missingEvidence: [L.ballNotTracked],
      focus: ['coordination', 'positioning'],
      score: 1.2 + focusBonus(ctx, ['coordination', 'positioning']),
    });
  }
  for (const a of ctx.observations.filter((x) => x.type === 'advance' && x.roles[0] === 'me' && (x.values.to_m as number) <= 4.5)) {
    const deep = ctx.observations.find((o) => o.type === 'opponents_deep' && o.start <= a.start + 0.5 && o.end >= a.end - 0.5);
    if (!deep) continue;
    out.push({
      ...base(ctx, 'net_vs_deep_opponents', 'positive', ['me', 'opp1', 'opp2'], a.start, a.end, [a, deep]),
      title: L.netVsDeep.title,
      moments: [
        { phase: 'before', t: deep.start, observationId: deep.id, text: L.netVsDeep.momentOpp },
        { phase: 'during', t: a.start, observationId: a.id, text: t(opts.locale, L.netVsDeep.moment, { from: a.values.from_m as number, to: dist(a.values.to_m as number) }) },
      ],
      interpretation: L.netVsDeep.interpretation,
      alternative: L.netVsDeep.alternative,
      action: L.netVsDeep.conditions,
      drill: null,
      confidence: confidenceFrom(ctx.cov.me, 0.5),
      missingEvidence: [L.ballNotTracked],
      focus: ['positioning'],
      score: 1.0 + focusBonus(ctx, ['positioning']),
    });
  }
  for (const o of ctx.observations.filter((x) => x.type === 'net_pair')) {
    const dur = o.values.duration_s as number;
    out.push({
      ...base(ctx, 'net_pair', 'positive', ['me', 'partner'], o.start, o.end, [o]),
      title: L.netPair.title,
      moments: [{ phase: 'during', t: o.start, observationId: o.id, text: t(opts.locale, L.netPair.moment, { dur }) }],
      interpretation: L.netPair.interpretation,
      alternative: null,
      action: L.netPair.conditions,
      drill: null,
      confidence: confidenceFrom(ctx.cov.pair, 1),
      missingEvidence: [L.ballNotTracked],
      focus: ['positioning', 'coordination'],
      score: 0.8 + Math.min(dur, 8) / 8 + focusBonus(ctx, ['positioning', 'coordination']),
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------
// Report assembly

export function selectFindings(all: Finding[], mode: AnalysisOptions['mode'], max = 6): Finding[] {
  const general = all.filter((f) => f.kind === 'context').sort((a, b) => b.score - a.score);
  if (general.length) return dedupeOverlaps(general).slice(0, max).sort((a, b) => a.start - b.start);
  const adj = all.filter((f) => f.kind === 'adjustment').sort((a, b) => b.score - a.score);
  const pos = all.filter((f) => f.kind === 'positive').sort((a, b) => b.score - a.score);
  let sel: Finding[];
  switch (mode) {
    case 'bad':
      // the decisions that may have contributed: adjustments first, earliest contributor included
      sel = [...adj.slice(0, 3), ...pos.slice(0, 1)];
      break;
    case 'good':
      sel = [...pos.slice(0, 3), ...adj.slice(0, 1)];
      break;
    case 'open':
      sel = [...pos.slice(0, 1), ...adj.slice(0, 1)];
      break;
    default:
      sel = [...adj.slice(0, 4), ...pos.slice(0, 2)];
  }
  return dedupeOverlaps(sel).slice(0, max).sort((a, b) => a.start - b.start);
}

function dedupeOverlaps(f: Finding[]): Finding[] {
  const out: Finding[] = [];
  for (const x of f) if (!out.some((y) => y.type === x.type && y.team === x.team && y.pointId === x.pointId && x.start < y.end && y.start < x.end)) out.push(x);
  return out;
}

export function buildReport(args: {
  videoId: string; rev: number; input: AnalysisInput; opts: AnalysisOptions;
  points: { spec: PointSpec; analysis: PointAnalysis | null; failed?: boolean }[];
  /** No player selected: a general report about the two pairs. */
  general?: boolean;
}): Report {
  const { videoId, rev, input, opts } = args;
  const general = !!args.general;
  const L = S(opts.locale);
  const analyses = args.points.map((p) => p.analysis).filter(Boolean) as PointAnalysis[];
  const all = analyses.flatMap((a) => a.findings);
  const multi = opts.mode === 'points' || opts.mode === 'match' || args.points.length > 1;
  const findings = selectFindings(all, opts.mode, multi ? 8 : 4);

  // patterns across points (denominator = points where pair coverage allowed measurement)
  const eligible = analyses.filter((a) => a.coverage.pair >= MIN_PAIR_COVERAGE);
  const byType = new Map<string, Finding[]>();
  for (const f of all) byType.set(f.type, [...(byType.get(f.type) ?? []), f]);
  const patterns: Pattern[] = [];
  for (const [type, fs] of byType) {
    const pts = new Set(fs.map((f) => f.pointId));
    const reps = [...fs].sort((a, b) => b.score - a.score).slice(0, 3);
    patterns.push({
      type, kind: fs[0].kind, title: fs[0].title, occurrences: pts.size, eligible: Math.max(eligible.length, pts.size),
      examples: reps.map((f) => ({ pointId: f.pointId!, start: f.evidence.start, end: f.evidence.end })),
      contrast: contrastFor(type, byType, opts),
    });
  }
  patterns.sort((a, b) => b.occurrences - a.occurrences);
  const adjustments = patterns.filter((p) => p.kind === 'adjustment');
  // across several points, only something seen in at least two points is a pattern
  if (multi) for (let i = patterns.length - 1; i >= 0; i--) if (patterns[i].occurrences < 2) patterns.splice(i, 1);
  const priorities: Priority[] = (multi ? adjustments.filter((p) => p.occurrences >= 2 || analyses.length <= 2) : adjustments)
    .slice(0, 3).map((p, i) => {
      const f = byType.get(p.type)![0];
      return {
        rank: i + 1, type: p.type, title: p.title,
        why: t(opts.locale, L.priorityWhy, { k: p.occurrences, n: p.eligible }),
        action: f.action, drill: f.drill ?? '', examples: p.examples,
      };
    });
  const strengths = patterns.filter((p) => p.kind === 'positive');
  if (general) patterns.length = 0; // patterns and priorities are personal coaching, not part of a general report

  const sec = (s: PointAnalysis['status']) => analyses.filter((a) => a.status === s).reduce((x, a) => x + (a.end - a.start), 0);
  const limitations: string[] = [L.limitations.ball, L.limitations.technique];
  const visMax = input.calibrations.find((c) => c.calibration?.valid)?.calibration?.visible_y_range?.[1];
  if (visMax !== undefined && visMax < 19.5) limitations.push(t(opts.locale, L.limitations.nearBack, { m: round(20 - visMax, 1) }));
  const manual = input.calibrations.find((c) => c.calibration?.valid && c.calibration.method === 'manual')?.calibration;
  if (manual?.check) limitations.push(t(opts.locale, L.limitations.manualCalibration, { n: manual.check.n, m: (manual.check.maxHoldOutM ?? 0).toFixed(1) }));
  const staticFrac = Number(input.quality.static_camera_frac ?? 1);
  if (staticFrac < 0.95) limitations.push(t(opts.locale, L.limitations.crop, { pct: Math.round((1 - staticFrac) * 100) }));
  if (input.quality.stabilized_pan) limitations.push(L.limitations.pannedCrop);
  if (!input.calibrations.some((c) => c.calibration?.valid)) limitations.push(L.limitations.noCalibration);
  for (const a of analyses) if (a.statusReason && !limitations.includes(a.statusReason)) limitations.push(a.statusReason);
  for (const a of analyses) for (const o of a.observations.filter((x) => x.type === 'visibility_gap')) {
    limitations.push(t(opts.locale, L.visibility.note, { s: fmt(o.start), e: fmt(o.end), reason: L.visibility.reasons[o.values.reason as string] ?? '' }));
  }

  const summary: string[] = [];
  if (opts.mode === 'bad') summary.push(L.modeBad);
  if (opts.mode === 'good') summary.push(L.modeGood);
  const unconfirmed = analyses.filter((a) => a.status === 'unconfirmed').length;
  const judged = analyses.length - unconfirmed;
  // Ask for confirmation only where the answer matters: an interval that would yield nothing even if it were
  // play is reported as such, and the user is not sent to mark boundaries for no gain.
  const worthAsking = analyses.filter((a) => a.status === 'unconfirmed' && (a.potential ?? 1) > 0).length;
  if (general) summary.push(L.general.intro);
  // v2 evidence: an uncertain stretch is not a task for the user. It is mentioned once, as an option.
  const v2 = args.points.some((p) => p.spec.play?.v === 2);
  if (v2) { if (worthAsking && input.audio?.has_audio !== false) summary.push(L.auto.optionalConfirm); }
  else if (worthAsking) summary.push(worthAsking === 1 ? L.confirmPointsOne : t(opts.locale, L.confirmPoints, { n: worthAsking }));
  else if (unconfirmed) summary.push(L.confirmNotNeeded);
  // An empty report must say why it is empty. "Nothing met the evidence threshold" is true only when
  // positions were actually measured; when no confirmed point could be measured, give that reason instead.
  const measured = analyses.filter((a) => a.status === 'analyzed' || a.status === 'partial').length;
  const calibrated = input.calibrations.some((c) => c.calibration?.valid);
  const reasons = [...new Set(analyses.filter((a) => a.status !== 'unconfirmed').map((a) => a.statusReason).filter(Boolean) as string[])];
  // nobody confirmed anything when every analysed point came from the exchange detector: the wording must not say so
  const allAuto = args.points.filter((p) => p.spec.confirmed).every((p) => p.spec.auto);
  if (!findings.length && judged > 0) {
    if (!measured) summary.push(allAuto ? L.sections.autoNotMeasured : L.notMeasured, ...(calibrated ? reasons : [L.limitations.noCalibration]));
    else {
      summary.push(L.noFindings);
      if (reasons.length) summary.push(L.noFindingsWhy, ...reasons);
    }
  }
  const featured = pickFeatured(args.points, L);
  if (featured) summary.unshift(featured.note);
  const silent = input.audio?.has_audio === false;
  if (!args.points.length) summary.push(silent ? L.auto.noAudio : L.auto.noExchange);
  else if (silent && v2 && unconfirmed && !judged) summary.push(L.auto.noAudioFollowed);
  const headline = !args.points.length ? (silent ? L.auto.headlineNoAudio : L.auto.headlineNoExchange)
    : v2 && unconfirmed && !judged ? (silent ? L.auto.headlineNoAudio : L.auto.headlineUncertainOnly)
    : worthAsking && !judged ? L.headlineConfirm
    : unconfirmed && !judged ? L.headlineNoPlay
    : judged > 0 && !measured ? (allAuto ? L.sections.autoHeadlineNotMeasured : L.headlineNotMeasured)
    : general ? (findings.length ? t(opts.locale, L.general.headline, { n: findings.length }) : L.general.headlineNone)
    : findings.length === 0 ? L.headlineNone
    : findings.length === 1 ? L.headlineOne : t(opts.locale, L.headlineReady, { n: findings.length });

  return {
    videoId, rev, mode: opts.mode, level: opts.level, locale: opts.locale, generatedAt: Date.now(),
    headline,
    summary, findings,
    points: args.points.map((p) => ({
      pointId: p.spec.id, idx: p.spec.idx, start: p.spec.start, end: p.spec.end,
      status: p.failed ? 'failed' : p.analysis?.status ?? 'pending', statusReason: p.analysis?.statusReason ?? null,
      findingCount: p.analysis?.findings.length ?? 0, confirmed: p.spec.confirmed, auto: !!p.spec.auto, partial: p.spec.play?.partial ?? null,
    })),
    featured,
    timeline: buildTimeline(input, args.points.map((p) => p.spec)),
    needsConfirmation: worthAsking > 0 && !v2,
    general,
    sections: buildSections(input, opts, args.points, general),
    patterns, priorities: general ? [] : priorities.slice(0, 3), strengths: general ? [] : strengths,
    coverage: {
      totalSeconds: round(input.video.duration, 1),
      analyzedSeconds: round(sec('analyzed'), 1), partialSeconds: round(sec('partial'), 1), skippedSeconds: round(sec('skipped'), 1),
      points: {
        analyzed: analyses.filter((a) => a.status === 'analyzed').length,
        partial: analyses.filter((a) => a.status === 'partial').length,
        skipped: analyses.filter((a) => a.status === 'skipped').length,
        failed: args.points.filter((p) => p.failed).length,
        unconfirmed,
      },
    },
    limitations: [...new Set(limitations)],
    engine: { version: ENGINE_VERSION, llm: false },
  };
}

/** The exchange to open first: the last one established as play. Recency ranks; it never establishes play. */
function pickFeatured(points: { spec: PointSpec }[], L: ReturnType<typeof S>): Report['featured'] {
  const specs = points.map((p) => p.spec).sort((a, b) => a.start - b.start);
  let k = -1;
  specs.forEach((s, i) => { if (s.confirmed) k = i; });
  if (k < 0) return null;
  const s = specs[k];
  const partial = s.play?.partial ?? null;
  const later = specs.slice(k + 1).some((x) => !x.confirmed);
  const reason = later ? 'later_uncertain' as const : partial === 'end' || partial === 'both' ? 'cut_off' as const : 'last_supported' as const;
  const silentLater = later && specs.slice(k + 1).some((x) => !x.confirmed && x.play?.reason === 'no_sound');
  const note = [silentLater ? L.auto.featured.later_uncertain_silent : L.auto.featured[reason], partial === 'start' || partial === 'both' ? L.auto.cutStart : ''].filter(Boolean).join(' ');
  return { pointId: s.id, idx: s.idx, start: s.start, end: s.end, reason, partial, note };
}

/** The whole clip in order. Exchanges come from the points as they are now (a person may have edited them). */
function buildTimeline(input: AnalysisInput, specs: PointSpec[]): Report['timeline'] {
  const dur = input.video.duration;
  const out: NonNullable<Report['timeline']> = [];
  const sorted = [...specs].sort((a, b) => a.start - b.start);
  const hints = (input.timeline ?? []).filter((x) => x.state === 'preparation' || x.state === 'ball_collection');
  // without sound nothing tells a pause from play: what lies between the marked stretches stays unnamed
  const silent = input.audio?.has_audio === false;
  const gap = (a: number, b: number) => {
    if (b - a < 0.1 || silent) return;
    let t = a;
    for (const h of hints) {
      const s = Math.max(a, h.start), e = Math.min(b, h.end);
      if (e - s < 0.3 || s < t) continue;
      if (s - t >= 0.1) out.push({ start: round(t, 2), end: round(s, 2), state: 'pause', inferred: true });
      out.push({ start: round(s, 2), end: round(e, 2), state: h.state, inferred: true });
      t = e;
    }
    if (b - t >= 0.1) out.push({ start: round(t, 2), end: round(b, 2), state: 'pause', inferred: true });
  };
  let t = 0;
  for (const s of sorted) {
    gap(t, s.start);
    out.push({ start: round(s.start, 2), end: round(s.end, 2), state: s.confirmed ? 'play' : 'uncertain' });
    t = Math.max(t, s.end);
  }
  gap(t, dur);
  return out;
}

/**
 * What was measured and what is missing, part by part. A report with few or no findings must still say what the
 * analysis could see: which evidence exists, which does not, and what the missing part prevents.
 */
function buildSections(input: AnalysisInput, opts: AnalysisOptions, points: { spec: PointSpec; analysis: PointAnalysis | null }[], general: boolean): ReportSection[] {
  const L = S(opts.locale), X = L.sections, loc = opts.locale;
  const out: ReportSection[] = [];
  const dur = input.video.duration || 0;
  const analyses = points.map((p) => p.analysis).filter(Boolean) as PointAnalysis[];
  // court
  const cals = input.calibrations.filter((c) => c.calibration?.valid);
  const calSec = cals.reduce((s, c) => s + (c.end - c.start), 0);
  const staticSec = input.camera_segments.filter((s) => s.static).reduce((s, c) => s + (c.end - c.start), 0);
  const court: string[] = [];
  for (const c of cals) {
    const k = c.calibration!;
    const span = `${fmt(c.start)}–${fmt(c.end)}`;
    const m = k.check?.maxHoldOutM;
    if (k.method === 'manual') court.push(t(loc, X.courtManual, { span, n: k.check?.n ?? 0, m: (m ?? 0).toFixed(1) }));
    else if (k.check && m !== null && m !== undefined) court.push(t(loc, X.courtAutoChecked, { span, n: k.check.n, m: m.toFixed(1) }));
    else court.push(t(loc, X.courtAuto, { span }));
    if (k.visible_y_range[1] < 19.5) court.push(t(loc, L.limitations.nearBack, { m: round(20 - k.visible_y_range[1], 1) }));
  }
  if (dur && staticSec < 0.95 * dur) court.push(t(loc, X.courtMoving, { pct: Math.round((1 - staticSec / dur) * 100) }));
  if (cals.length && calSec < staticSec - 1) court.push(X.courtUncalibrated);
  if (!cals.length) court.push(X.courtNone);
  out.push({ key: 'court', title: X.court, status: !cals.length ? 'missing' : dur && calSec >= 0.95 * dur ? 'ok' : 'partial', lines: court });
  // players
  // tracks are fragments of people, so their number says little; the most that are present at one moment does
  const long = input.tracks.filter((tr) => tr.end - tr.start >= 3);
  const people = long.reduce((mx, tr) => Math.max(mx, long.filter((o) => o.start <= tr.start && o.end >= tr.start).length), 0);
  const players: string[] = [t(loc, X.people, { n: people })];
  const done = analyses.filter((a) => a.status === 'analyzed' || a.status === 'partial');
  const weighted = (f: (a: PointAnalysis) => number) => {
    const w = done.reduce((s, a) => s + (a.end - a.start), 0);
    return w ? Math.round((done.reduce((s, a) => s + f(a) * (a.end - a.start), 0) / w) * 100) : 0;
  };
  if (general) players.push(X.noIdentity);
  else if (done.length) players.push(t(loc, X.coverageMe, { me: weighted((a) => a.coverage.me), pair: weighted((a) => a.coverage.pair) }));
  if (!cals.length) players.push(X.playersNoCourt);
  const pairLow = done.some((a) => a.coverage.pair < MIN_PAIR_COVERAGE);
  out.push({ key: 'players', title: X.players, status: !cals.length || !people ? 'missing' : general || pairLow ? 'partial' : 'ok', lines: players });
  // play
  const conf = points.filter((p) => p.spec.confirmed), cand = points.filter((p) => !p.spec.confirmed);
  const play: string[] = [];
  const secs = (ps: typeof conf) => round(ps.reduce((s, p) => s + (p.spec.end - p.spec.start), 0), 1);
  const byUser = conf.filter((p) => !p.spec.auto), byAuto = conf.filter((p) => p.spec.auto);
  if (byUser.length) play.push(t(loc, X.playConfirmed, { n: byUser.length, s: secs(byUser) }));
  const bySound = byAuto.filter((p) => p.spec.play?.basis !== 'window'), byWindow = byAuto.filter((p) => p.spec.play?.basis === 'window');
  if (bySound.length) play.push(t(loc, bySound.length === 1 ? X.playAutoOne : X.playAuto, { n: bySound.length, s: secs(bySound) }));
  for (const p of byWindow) play.push(t(loc, X.playAutoSilent, { n: p.spec.play?.turns ?? 2, s: round(p.spec.end - p.spec.start, 1) }));
  for (const p of cand) {
    const span = `${fmt(p.spec.start)}–${fmt(p.spec.end)}`;
    const ev = p.spec.play;
    if (ev?.v === 2) { play.push(t(loc, ev.reason === 'no_sound' ? X.playUncertainSilent : X.playUncertain, { span })); continue; }
    const why = ev?.status === 'corroborated' ? X.playWhyChecked : ev?.reason === 'one_sided_motion' ? X.playWhyOneSided : ev?.reason === 'no_court_positions' ? X.playWhyNoCourt : X.playWhyAudio;
    play.push(t(loc, (p.analysis?.potential ?? 1) > 0 ? X.playCandidateAsk : X.playCandidateEmpty, { span, why }));
  }
  if (!points.length) play.push(X.playNone);
  out.push({ key: 'play', title: X.play, status: conf.length && !cand.length ? 'ok' : conf.length ? 'partial' : 'missing', lines: play });
  out.push({ key: 'ball', title: X.ball, status: 'missing', lines: [L.limitations.ball, L.limitations.technique] });
  return out;
}

/** For an adjustment pattern, find a point where the same decision type was handled the positive way. */
function contrastFor(type: string, byType: Map<string, Finding[]>, opts: AnalysisOptions): Pattern['contrast'] {
  const pairs: Record<string, string> = { staggered_advance: 'sync_advance', retreat_alone: 'retreat_together' };
  const pos = pairs[type] ? byType.get(pairs[type]) : undefined;
  if (!pos?.length) return null;
  const f = pos[0];
  const L = S(opts.locale);
  return { pointId: f.pointId!, start: f.evidence.start, end: f.evidence.end, note: t(opts.locale, L.contrast, { note: f.title }) };
}
