import { observe, resetIds } from './observe';
import { buildSeries, coverage, deriveSide, RoleSeries, round, teamSide } from './series';
import { fmt, pick, S, t } from './text';
import type {
  AnalysisInput, AnalysisOptions, Confidence, Finding, Focus, Identity, Observation, Pattern, PointAnalysis,
  PointSpec, Priority, Report, Role,
} from './types';
import { validateFinding } from './schema';

export const ENGINE_VERSION = 'coach-1.0.0';
const MIN_PAIR_COVERAGE = 0.5;
const HZ = 10;

export function analyzePoint(input: AnalysisInput, identity: Identity, point: PointSpec, opts: AnalysisOptions, videoId: string): PointAnalysis {
  resetIds();
  const L = S(opts.locale);
  const start = Math.max(0, point.start), end = Math.min(input.video.duration, point.end);
  // No tactical feedback on an interval nobody has established as play: positions measured while someone
  // collects a ball or walks to the bench look exactly like "went to the net alone".
  if (!point.confirmed) return { ...skipped(point, L.limitations.unconfirmed), status: 'unconfirmed' };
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
      if (g.start - ctx.start <= 1.0) continue;
    }
    const moments: Finding['moments'] = [];
    if (adv) moments.push({ phase: 'before', t: adv.start, observationId: adv.id, text: t(opts.locale, fwd === 'me' ? L.staggered.momentAdvanceMe : L.staggered.momentAdvancePartner, { from: adv.values.from_m as number, to: dist(adv.values.to_m as number) }) });
    moments.push({ phase: 'during', t: g.start, observationId: g.id, text: t(opts.locale, L.staggered.momentGap, { gap: g.values.max_gap_m as number, dur: g.values.duration_s as number }) });
    if (backAdvDuring) moments.push({ phase: 'after', t: backAdvDuring.start, observationId: backAdvDuring.id, text: t(opts.locale, L.staggered.momentLate, { who: back === 'me' ? L.you : L.partner }) });
    else if (fwdRetreat) moments.push({ phase: 'after', t: fwdRetreat.start, observationId: fwdRetreat.id, text: t(opts.locale, L.staggered.momentClose, { who: fwd === 'me' ? L.you : L.partner }) });
    const dur = g.values.duration_s as number, gap = g.values.max_gap_m as number;
    const obs = [g, adv, backAdvDuring ?? fwdRetreat].filter(Boolean) as Observation[];
    const missing = [L.ballNotTracked, L.outcomeUnknown];
    const lb = lookbackNote(ctx, g.end);
    const s0 = adv ? Math.min(adv.start, g.start) : g.start;
    out.push({
      ...base(ctx, 'staggered_advance', 'adjustment', ['me', 'partner'], s0, g.end, obs),
      title: !adv ? L.staggered.titleStanding : fwd === 'me' ? L.staggered.titleMe : L.staggered.titlePartner,
      moments,
      interpretation: L.staggered.interpretation + (lb ? ` ${lb}` : ''),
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
  for (const x of f) if (!out.some((y) => y.type === x.type && y.pointId === x.pointId && x.start < y.end && y.start < x.end)) out.push(x);
  return out;
}

export function buildReport(args: {
  videoId: string; rev: number; input: AnalysisInput; opts: AnalysisOptions;
  points: { spec: PointSpec; analysis: PointAnalysis | null; failed?: boolean }[];
}): Report {
  const { videoId, rev, input, opts } = args;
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

  const sec = (s: PointAnalysis['status']) => analyses.filter((a) => a.status === s).reduce((x, a) => x + (a.end - a.start), 0);
  const limitations: string[] = [L.limitations.ball, L.limitations.technique];
  const visMax = input.calibrations.find((c) => c.calibration?.valid)?.calibration?.visible_y_range?.[1];
  if (visMax !== undefined && visMax < 19.5) limitations.push(t(opts.locale, L.limitations.nearBack, { m: round(20 - visMax, 1) }));
  const manual = input.calibrations.find((c) => c.calibration?.valid && c.calibration.method === 'manual')?.calibration;
  if (manual?.check) limitations.push(t(opts.locale, L.limitations.manualCalibration, { n: manual.check.n, m: manual.check.maxHoldOutM.toFixed(1) }));
  const staticFrac = Number(input.quality.static_camera_frac ?? 1);
  if (staticFrac < 0.95) limitations.push(t(opts.locale, L.limitations.crop, { pct: Math.round((1 - staticFrac) * 100) }));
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
  if (unconfirmed) summary.push(unconfirmed === 1 ? L.confirmPointsOne : t(opts.locale, L.confirmPoints, { n: unconfirmed }));
  // An empty report must say why it is empty. "Nothing met the evidence threshold" is true only when
  // positions were actually measured; when no confirmed point could be measured, give that reason instead.
  const measured = analyses.filter((a) => a.status === 'analyzed' || a.status === 'partial').length;
  const calibrated = input.calibrations.some((c) => c.calibration?.valid);
  const reasons = [...new Set(analyses.filter((a) => a.status !== 'unconfirmed').map((a) => a.statusReason).filter(Boolean) as string[])];
  if (!findings.length && judged > 0) {
    if (!measured) summary.push(L.notMeasured, ...(calibrated ? reasons : [L.limitations.noCalibration]));
    else {
      summary.push(L.noFindings);
      if (reasons.length) summary.push(L.noFindingsWhy, ...reasons);
    }
  }
  const headline = unconfirmed && !judged ? L.headlineConfirm
    : judged > 0 && !measured ? L.headlineNotMeasured
    : findings.length === 0 ? L.headlineNone
    : findings.length === 1 ? L.headlineOne : t(opts.locale, L.headlineReady, { n: findings.length });

  return {
    videoId, rev, mode: opts.mode, level: opts.level, locale: opts.locale, generatedAt: Date.now(),
    headline,
    summary, findings,
    points: args.points.map((p) => ({
      pointId: p.spec.id, idx: p.spec.idx, start: p.spec.start, end: p.spec.end,
      status: p.failed ? 'failed' : p.analysis?.status ?? 'pending', statusReason: p.analysis?.statusReason ?? null,
      findingCount: p.analysis?.findings.length ?? 0, confirmed: p.spec.confirmed,
    })),
    needsConfirmation: unconfirmed > 0,
    patterns, priorities: priorities.slice(0, 3), strengths,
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

/** For an adjustment pattern, find a point where the same decision type was handled the positive way. */
function contrastFor(type: string, byType: Map<string, Finding[]>, opts: AnalysisOptions): Pattern['contrast'] {
  const pairs: Record<string, string> = { staggered_advance: 'sync_advance', retreat_alone: 'retreat_together' };
  const pos = pairs[type] ? byType.get(pairs[type]) : undefined;
  if (!pos?.length) return null;
  const f = pos[0];
  const L = S(opts.locale);
  return { pointId: f.pointId!, start: f.evidence.start, end: f.evidence.end, note: t(opts.locale, L.contrast, { note: f.title }) };
}
