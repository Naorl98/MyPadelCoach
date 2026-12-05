import type { Role } from '../shared/coach/types';

export type Assign = Record<number, Role | 'none'>;
type Tr = { id: number; start: number; end: number; n: number; side: string | null; on_court_frac: number; member?: boolean | null };

export const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) => a.start < b.end && b.start < a.end;

// A re-found player can overlap their own previous fragment for a moment (two boxes on one person), so only a
// clear stretch of being seen side by side counts as "two different people".
const TOGETHER_S = 1.5;
export const together = (a: { start: number; end: number }, b: { start: number; end: number }) => Math.min(a.end, b.end) - Math.max(a.start, b.start) >= TOGETHER_S;

/**
 * Tracking loses a player who leaves the picture and finds them again as a new fragment. Once "me" and the
 * partner are chosen, a fragment on their side of the net that is seen at the same time as one of them cannot
 * be that one, so it is suggested as the other. Fragments that overlap both or neither stay for the user.
 */
export function autoTeam(tracks: Tr[], a: Assign): Assign {
  const out: Assign = { ...a };
  const of = (r: Role) => tracks.filter((x) => out[x.id] === r);
  const side = of('me')[0]?.side;
  if (!side || !of('partner').length) return out;
  const open = () => tracks.filter((x) => x.side === side && (x.member === undefined ? x.on_court_frac >= 0.5 : x.member === true) && x.end - x.start >= 2 && !(x.id in out)).sort((x, y) => y.n - x.n);
  for (let changed = true; changed;) {
    changed = false;
    for (const tr of open()) {
      const withMe = of('me').some((o) => together(o, tr)), withPartner = of('partner').some((o) => together(o, tr));
      if (withMe !== withPartner) { out[tr.id] = withMe ? 'partner' : 'me'; changed = true; break; }
    }
  }
  return out;
}
