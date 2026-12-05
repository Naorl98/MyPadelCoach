import type { Identity, Role } from '../shared/coach/types';
import type { Selection, SelectionTrack } from '@/features/coach';

/** Somebody of the filmed court. People on other courts and passers-by are never offered as players. */
export const isCandidate = (x: { member?: boolean | null; on_court_frac: number }) => (x.member === undefined ? x.on_court_frac >= 0.5 : x.member === true);

/**
 * One entry per player instead of one per track fragment. The analysis groups the fragments of each of the
 * (at most four) people of the filmed court; a picker that works on these entries asks for two taps and never
 * for sorting ids. Each entry carries the id of its first fragment; `expand` turns a choice back into fragments.
 * Returns null for videos analysed before players were grouped: those keep the fragment picker.
 */
export function playerEntries(sel: Selection): { tracks: SelectionTrack[]; expand: (id: number) => number[]; entryOf: (trackId: number) => number | null } | null {
  if (!sel.players?.length) return null;
  const groups = sel.players.map((p) => ({ p, trs: p.tracks.map((id) => sel.tracks.find((x) => x.id === id)).filter((x): x is SelectionTrack => !!x) })).filter((g) => g.trs.length);
  if (!groups.length) return null;
  const tracks = groups.map(({ p, trs }) => ({
    ...trs[0], side: p.side, member: true, on_court_frac: 1,
    start: Math.min(...trs.map((x) => x.start)), end: Math.max(...trs.map((x) => x.end)), n: trs.reduce((s, x) => s + x.n, 0),
    thumb: trs.map((x) => x.thumb).find(Boolean) ?? null,
    path: trs.flatMap((x) => x.path).sort((a, b) => a[0] - b[0]),
  }));
  const ids = new Map(groups.map((g) => [g.trs[0].id, g.trs.map((x) => x.id)]));
  return {
    tracks,
    expand: (id) => ids.get(id) ?? [id],
    entryOf: (trackId) => { for (const [k, v] of ids) if (v.includes(trackId)) return k; return null; },
  };
}

/** Roles chosen on player entries, written out as the track fragments the API stores. */
export function identityOfEntries(assign: Record<number, Role | 'none'>, expand: (id: number) => number[]): Identity {
  const idn: Identity = { me: [], partner: [], opp1: [], opp2: [] };
  for (const [id, r] of Object.entries(assign)) if (r !== 'none') idn[r].push(...expand(Number(id)));
  return idn;
}

/**
 * Track fragments for the manual picker: everyone seen for 2 s who is not known to be outside the filmed court.
 * Older videos carry no membership; there the share of time on the court decides, and when no court was found
 * (nobody qualifies) every fragment is listed, as before.
 */
export function pickableTracks<T extends { start: number; end: number; member?: boolean | null; on_court_frac: number }>(tracks: T[]): T[] {
  const long = tracks.filter((x) => x.end - x.start >= 2);
  const kept = long.filter((x) => (x.member === undefined ? x.on_court_frac >= 0.5 : x.member !== false));
  return (kept.length ? kept : long).sort((a, b) => b.on_court_frac - a.on_court_frac || a.start - b.start);
}
