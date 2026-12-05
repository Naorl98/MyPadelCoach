// Editing the excerpts of the highlight reel on the phone: reorder, trim in half-second steps, replace.
// Pure (no React, no device API), so the Node tests exercise it. The server checks the same rules again
// (web/src/shared/reel.ts `checkSegments`).
import type { ReelCand, ReelSeg, ReelSource } from '../../../web/src/client/api';
import { checkSegments } from '../../../web/src/shared/reel';

export const STEP = 0.5;
export interface SegLimits { minSeg: number; maxSeg: number }
const r2 = (n: number) => Math.round(n * 100) / 100;

/** 75.5 -> "1:15.5", 12 -> "0:12". */
export function stamp(sec: number): string {
  const t = Math.max(0, Math.round(sec * 10) / 10);
  const m = Math.floor(t / 60), s = t - m * 60;
  const whole = Math.floor(s), tenth = Math.round((s - whole) * 10);
  return `${m}:${String(whole).padStart(2, '0')}${tenth ? `.${tenth}` : ''}`;
}

export const totalSeconds = (segs: Pick<ReelSeg, 'start' | 'end'>[]) => r2(segs.reduce((n, g) => n + (g.end - g.start), 0));

/** The excerpt at `i` one place up (-1) or down (+1). Out of range: the same list. */
export function moveSeg<T>(segs: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (i < 0 || i >= segs.length || j < 0 || j >= segs.length) return segs;
  const out = [...segs];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

/**
 * One edge of an excerpt moved by `by` seconds. The result stays inside the source (when its length is known)
 * and between the shortest and the longest excerpt allowed; a step that cannot be taken returns the excerpt unchanged.
 */
export function trimSeg<T extends Pick<ReelSeg, 'start' | 'end'>>(seg: T, edge: 'start' | 'end', by: number, limits: SegLimits, duration: number | null): T {
  let { start, end } = seg;
  if (edge === 'start') start = Math.min(Math.max(0, start + by), end - limits.minSeg);
  else end = Math.max(duration === null ? end + by : Math.min(duration, end + by), start + limits.minSeg);
  if (edge === 'start') start = Math.max(start, end - limits.maxSeg, 0);
  else end = Math.min(end, start + limits.maxSeg);
  start = r2(start); end = r2(end);
  if (start < 0 || end - start < limits.minSeg - 0.001 || end - start > limits.maxSeg + 0.001 || (duration !== null && end > duration + 0.5)) return seg;
  return start === seg.start && end === seg.end ? seg : { ...seg, start, end };
}

const overlap = (a: Pick<ReelSeg, 'start' | 'end'>, b: Pick<ReelSeg, 'start' | 'end'>) => Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start));

/** The suggested excerpt this one was cut from (most of it lies inside the suggestion), if any. */
export function candidateOf(seg: ReelSeg, sources: Pick<ReelSource, 'id' | 'candidates'>[]): ReelCand | null {
  const src = sources.find((s) => s.id === seg.sourceId);
  let best: ReelCand | null = null, most = 0;
  for (const c of src?.candidates ?? []) { const o = overlap(seg, c); if (o > most) { most = o; best = c; } }
  return best && most >= (seg.end - seg.start) / 2 ? best : null;
}

/** "לא ודאי": what the server said about the excerpt, otherwise what it said about the suggestion it came from. */
export const isUncertain = (seg: ReelSeg, sources: Pick<ReelSource, 'id' | 'candidates'>[]) => seg.uncertain ?? candidateOf(seg, sources)?.uncertain ?? false;

export interface Offer { sourceId: string; title: string; cand: ReelCand }
/** Suggestions of every ready source that the edit does not already use, per source in the order of the video. */
export function offers(sources: ReelSource[], segs: ReelSeg[]): Offer[] {
  const out: Offer[] = [];
  for (const s of sources) {
    if (s.status !== 'ready') continue;
    const used = segs.filter((g) => g.sourceId === s.id);
    for (const cand of [...s.candidates].sort((a, b) => a.start - b.start)) {
      if (!used.some((g) => overlap(g, cand) > 0.25)) out.push({ sourceId: s.id, title: s.title, cand });
    }
  }
  return out;
}

export const fromOffer = (o: Offer): ReelSeg => ({ sourceId: o.sourceId, start: o.cand.start, end: o.cand.end, uncertain: o.cand.uncertain, why: o.cand.why });

/** The error code the server would answer for this edit, or null. */
export const editProblem = (segs: ReelSeg[], sources: Pick<ReelSource, 'id' | 'duration' | 'status'>[]) =>
  checkSegments(segs, new Map(sources.filter((s) => s.status === 'ready').map((s) => [s.id, { duration: s.duration }])));

export const sameEdit = (a: ReelSeg[] | null, b: ReelSeg[] | null) =>
  !!a && !!b && a.length === b.length && a.every((g, i) => g.sourceId === b[i].sourceId && Math.abs(g.start - b[i].start) < 0.01 && Math.abs(g.end - b[i].end) < 0.01);
