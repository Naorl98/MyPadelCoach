// Which moments of an analysed video are worth offering to a highlight reel. Pure, so it is tested without a Worker.
// Nothing here decides what a moment *is* (a winner, a smash): only where reliable play was found and whether
// the selected player was in view.

export interface ReelCandidate {
  start: number; end: number;
  /** Higher is offered first. */
  score: number;
  /** Not a confirmed exchange: shown to the owner as "worth checking". */
  uncertain: boolean;
  why: string;
  /** Share of the excerpt in which the selected player was tracked; null when nobody is selected. */
  visible?: number | null;
}
export interface ReelPoint { start: number; end: number; source: 'auto' | 'user'; status: string | null }
export interface ReelSpan { start: number; end: number; state: string }
export interface ReelTrack { id: number; start: number; end: number }

export const REEL = { before: 1.5, after: 1.0, minSeg: 2, maxSeg: 20, maxSegments: 12, maxSeconds: 60, target: [30, 45] as [number, number], maxSources: 8 };

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/** Seconds of [start, end] covered by any of the tracks (their union), as a share. */
export function visibleShare(tracks: ReelTrack[], start: number, end: number): number {
  const spans = tracks.map((t) => [Math.max(start, t.start), Math.min(end, t.end)] as [number, number]).filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  let covered = 0, cur = -Infinity;
  for (const [a, b] of spans) { if (b > cur) { covered += b - Math.max(a, cur); cur = b; } }
  return end > start ? Math.min(1, covered / (end - start)) : 0;
}

/**
 * Exchanges become candidates with a little context around them. Known pauses and ball collection are never
 * padded into. On a replay clip the last reliable exchange is the one the player pressed the button for, so it
 * is offered first.
 */
export function reelCandidates(duration: number, points: ReelPoint[], timeline: ReelSpan[], tracks: ReelTrack[], me: number[] | null): ReelCandidate[] {
  const dead = timeline.filter((s) => s.state === 'pause' || s.state === 'ball_collection');
  const mine = me ? tracks.filter((t) => me.includes(t.id)) : null;
  const sorted = [...points].filter((p) => p.end > p.start).sort((a, b) => a.start - b.start);
  const reliable = (p: ReelPoint) => p.source === 'user' || p.status === 'supported' || p.status === 'corroborated';
  const lastReliable = [...sorted].reverse().find(reliable);
  const out: ReelCandidate[] = [];
  sorted.forEach((p, i) => {
    const prevEnd = i > 0 ? sorted[i - 1].end : 0, nextStart = i < sorted.length - 1 ? sorted[i + 1].start : duration;
    let start = Math.max(0, prevEnd, p.start - REEL.before), end = Math.min(duration, nextStart, p.end + REEL.after);
    // context must not reach into a stretch already known to be dead time
    for (const d of dead) {
      if (d.end <= p.start && d.end > start) start = d.end;
      if (d.start >= p.end && d.start < end) end = d.start;
    }
    if (end - start < REEL.minSeg) return;
    const ok = reliable(p);
    const visible = mine ? visibleShare(mine, p.start, p.end) : null;
    let score = ok ? 1 : 0.4;
    if (p === lastReliable) score += 0.3;
    if (visible !== null) score += visible < 0.2 ? -0.5 : 0.5 * visible;
    score += Math.min(0.2, (p.end - p.start) / 60); // a longer exchange, slightly
    out.push({ start: +start.toFixed(2), end: +end.toFixed(2), score: +score.toFixed(3), uncertain: !ok, why: !ok ? 'uncertain' : p === lastReliable ? 'last_exchange' : p.source === 'user' ? 'marked' : 'exchange', visible });
  });
  return out.sort((a, b) => b.score - a.score);
}

export interface ReelSegment { sourceId: string; start: number; end: number; uncertain?: boolean; why?: string }

/** The edit an owner sends: every excerpt inside its source, none overlapping another from the same source. */
export function checkSegments(segs: ReelSegment[], sources: Map<string, { duration: number | null }>): string | null {
  if (!segs.length) return 'no_segments';
  if (segs.length > REEL.maxSegments) return 'too_many_segments';
  let total = 0;
  for (const s of segs) {
    const src = sources.get(s.sourceId);
    if (!src) return 'unknown_source';
    const d = s.end - s.start;
    if (!(s.start >= 0) || !(d >= REEL.minSeg - 0.01)) return 'segment_too_short';
    if (d > REEL.maxSeg + 0.01) return 'segment_too_long';
    if (src.duration !== null && s.end > src.duration + 0.5) return 'segment_outside_source';
    total += d;
  }
  if (total > REEL.maxSeconds + 0.5) return 'reel_too_long';
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    if (segs[i].sourceId === segs[j].sourceId && overlap(segs[i].start, segs[i].end, segs[j].start, segs[j].end) > 0.25) return 'segments_overlap';
  }
  return null;
}
