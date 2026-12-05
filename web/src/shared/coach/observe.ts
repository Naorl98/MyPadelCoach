import { BACK_ZONE_M, NET_ZONE_M, RoleSeries, Sample, round, runs } from './series';
import type { Observation, Role } from './types';

// Thresholds chosen for wide behind-court footage: positions are accurate to roughly +-0.5 m on the
// floor (validated on the sample clip), so every threshold is several times that.
export const T = {
  depthGapM: 3.0,
  depthGapMinS: 1.0,
  moveM: 3.0,
  moveMaxS: 4.0,
  syncMaxLagS: 1.0,
  sameHalfMargin: 0.5,
  sameHalfMinS: 1.0,
  netPairMinS: 1.5,
  oppDeepMinS: 1.5,
  visibilityGapMinS: 1.5,
  // Standing in the middle of one's half: between "net position" and "back" (series.ts). A sample may sit a
  // little outside the zone (floor positions wobble by a few decimetres), but the average of the stretch has to
  // be clearly inside it, and passing through on the way up or back is not standing.
  midCourtMinS: 3.0,
  midCourtBand: [4.3, 6.7] as [number, number],
  midCourtMean: [4.8, 6.2] as [number, number],
  midCourtMaxTravelM: 1.5,
};

type SeriesByRole = Partial<Record<Role, RoleSeries>>;

let counter = 0;
const oid = (prefix: string) => `${prefix}-${(++counter).toString(36)}`;
export function resetIds(seed = 0) { counter = seed; }

export function observe(series: SeriesByRole, hz: number, pointKey: string): Observation[] {
  const out: Observation[] = [];
  const me = series.me, pa = series.partner;
  // a run that lasts s seconds spans s*hz + 1 samples (both ends count), so a 1.4 s run never passes a 1.5 s minimum
  const minRun = (s: number) => Math.max(2, Math.round(s * hz) + 1);
  const mk = (type: Observation['type'], s: Sample[], a: number, b: number, roles: Role[], values: Observation['values']): Observation => ({
    id: `${pointKey}:${oid(type)}`, type, start: s[a].t, end: s[b].t, roles, values, source: 'court_tracks',
  });

  // movements toward / away from the net, per player
  for (const r of ['me', 'partner', 'opp1', 'opp2'] as Role[]) {
    const s = series[r]?.samples;
    if (!s) continue;
    for (const m of movements(s, hz)) out.push(mk(m.dir, s, m.a, m.b, [r], { from_m: round(s[m.a].d!), to_m: round(s[m.b].d!), duration_s: round(s[m.b].t - s[m.a].t) }));
  }

  // one player standing in the middle of their half: needs only that player's own floor position, so it is
  // available when the partner is out of the picture
  for (const r of ['me', 'partner'] as Role[]) {
    const s = series[r]?.samples;
    if (!s) continue;
    for (const m of midCourtStays(s, hz)) out.push(mk('mid_court', s, m.a, m.b, [r], { mean_d_m: m.d, min_d_m: m.lo, max_d_m: m.hi, duration_s: round(s[m.b].t - s[m.a].t) }));
  }

  if (me && pa) {
    const a = me.samples, b = pa.samples;
    const n = Math.min(a.length, b.length);
    const both = (i: number) => a[i].d !== null && b[i].d !== null;

    // partners separated front/back
    for (const [s, e] of runs(n, (i) => both(i) && Math.abs(a[i].d! - b[i].d!) >= T.depthGapM)) {
      if (e - s + 1 < minRun(T.depthGapMinS)) continue;
      let maxGap = 0, sumGap = 0, cnt = 0, meForward = 0;
      for (let i = s; i <= e; i++) if (both(i)) {
        const g = Math.abs(a[i].d! - b[i].d!);
        maxGap = Math.max(maxGap, g); sumGap += g; cnt++;
        if (a[i].d! < b[i].d!) meForward++;
      }
      const forward: Role = meForward >= cnt / 2 ? 'me' : 'partner';
      const back: Role = forward === 'me' ? 'partner' : 'me';
      const fs = forward === 'me' ? a : b, bs = forward === 'me' ? b : a;
      out.push(mk('depth_gap', a, s, e, ['me', 'partner'], {
        forward, back, max_gap_m: round(maxGap), mean_gap_m: round(sumGap / Math.max(cnt, 1)),
        forward_min_d_m: round(Math.min(...range(s, e).filter((i) => fs[i].d !== null).map((i) => fs[i].d!))),
        back_mean_d_m: round(mean(range(s, e).filter((i) => bs[i].d !== null).map((i) => bs[i].d!))),
        duration_s: round(a[e].t - a[s].t),
      }));
    }

    // both at the net together
    for (const [s, e] of runs(n, (i) => both(i) && a[i].d! <= NET_ZONE_M && b[i].d! <= NET_ZONE_M)) {
      if (e - s + 1 < minRun(T.netPairMinS)) continue;
      out.push(mk('net_pair', a, s, e, ['me', 'partner'], { duration_s: round(a[e].t - a[s].t) }));
    }

    // both on the same half (lateral)
    const half = (v: number) => (v < 5 - T.sameHalfMargin ? 'L' : v > 5 + T.sameHalfMargin ? 'R' : 'C');
    for (const [s, e] of runs(n, (i) => a[i].lat !== null && b[i].lat !== null && half(a[i].lat!) !== 'C' && half(a[i].lat!) === half(b[i].lat!))) {
      if (e - s + 1 < minRun(T.sameHalfMinS)) continue;
      const h = half(a[s].lat!);
      out.push(mk('same_half', a, s, e, ['me', 'partner'], {
        half: h === 'L' ? 'left' : 'right', open_half: h === 'L' ? 'right' : 'left', duration_s: round(a[e].t - a[s].t),
        me_lat_m: round(mean(range(s, e).filter((i) => a[i].lat !== null).map((i) => a[i].lat!))),
        partner_lat_m: round(mean(range(s, e).filter((i) => b[i].lat !== null).map((i) => b[i].lat!))),
      }));
    }
  }

  // synchronized advances: me and partner both start an advance within syncMaxLagS
  const adv = (r: Role) => out.filter((o) => o.type === 'advance' && o.roles[0] === r);
  for (const x of adv('me')) for (const y of adv('partner')) {
    const lag = Math.abs(x.start - y.start);
    if (lag <= T.syncMaxLagS) {
      out.push({ id: `${pointKey}:${oid('sync')}`, type: 'sync_advance', start: Math.min(x.start, y.start), end: Math.max(x.end, y.end), roles: ['me', 'partner'], values: { lag_s: round(lag), me_to_m: x.values.to_m as number, partner_to_m: y.values.to_m as number }, source: 'court_tracks' });
    }
  }

  // opponents both back (context for net opportunities)
  const o1 = series.opp1?.samples, o2 = series.opp2?.samples;
  if (o1 && o2) {
    const n = Math.min(o1.length, o2.length);
    for (const [s, e] of runs(n, (i) => o1[i].d !== null && o2[i].d !== null && o1[i].d! >= BACK_ZONE_M && o2[i].d! >= BACK_ZONE_M)) {
      if (e - s + 1 < minRun(T.oppDeepMinS)) continue;
      out.push(mk('opponents_deep', o1, s, e, ['opp1', 'opp2'], { duration_s: round(o1[e].t - o1[s].t) }));
    }
  }

  // subject not measurable (out of view / feet cut / camera moving)
  if (me) {
    const s = me.samples;
    for (const [a, b] of runs(s.length, (i) => s[i].d === null, 0)) {
      if (b - a + 1 < minRun(T.visibilityGapMinS)) continue;
      const cut = range(a, b).filter((i) => s[i].cut).length;
      const unseen = range(a, b).filter((i) => !s[i].seen).length;
      out.push(mk('visibility_gap', s, a, b, ['me'], { duration_s: round(s[b].t - s[a].t), reason: unseen > (b - a + 1) / 2 ? 'not_detected' : cut > 0 ? 'feet_out_of_frame' : 'no_calibration' }));
    }
  }
  return out;
}

/** Stretches of at least T.midCourtMinS in which a player stays inside the mid-court band without travelling through it. */
export function midCourtStays(s: Sample[], hz: number): { a: number; b: number; d: number; lo: number; hi: number }[] {
  const out: { a: number; b: number; d: number; lo: number; hi: number }[] = [];
  const [lo, hi] = T.midCourtBand;
  // half a second out of sight is bridged; a longer hole ends the stretch (nobody knows where the player stood)
  for (const [a, b] of runs(s.length, (i) => s[i].d !== null && s[i].d! >= lo && s[i].d! <= hi, Math.round(hz / 2))) {
    const ds = range(a, b).filter((i) => s[i].d !== null).map((i) => s[i].d!);
    if (s[b].t - s[a].t < T.midCourtMinS || ds.length < 0.7 * (b - a + 1)) continue;
    const mn = Math.min(...ds), mx = Math.max(...ds);
    const avg = mean(ds);
    if (mx - mn > T.midCourtMaxTravelM || avg < T.midCourtMean[0] || avg > T.midCourtMean[1]) continue;
    out.push({ a, b, d: round(avg), lo: round(mn), hi: round(mx) });
  }
  return out;
}

/** Net movements >= T.moveM within <= T.moveMaxS, found on the smoothed distance-to-net signal. */
export function movements(s: Sample[], hz: number): { dir: 'advance' | 'retreat'; a: number; b: number }[] {
  const out: { dir: 'advance' | 'retreat'; a: number; b: number }[] = [];
  const maxLen = Math.round(T.moveMaxS * hz);
  let i = 0;
  while (i < s.length) {
    if (s[i].d === null) { i++; continue; }
    let found: { dir: 'advance' | 'retreat'; a: number; b: number } | null = null;
    for (let j = i + 1; j < Math.min(s.length, i + maxLen + 1); j++) {
      if (s[j].d === null) continue;
      const dd = s[j].d! - s[i].d!;
      if (Math.abs(dd) >= T.moveM) { found = { dir: dd < 0 ? 'advance' : 'retreat', a: i, b: j }; break; }
    }
    if (!found) { i++; continue; }
    // extend only while the player is still making ground in that direction: standing still at the end of a
    // movement is not part of it (a player who stops and stays must not stretch "moved back in N s")
    const sign = found.dir === 'advance' ? -1 : 1;
    let b = found.b, idle = 0;
    for (let j = b + 1; j < s.length; j++) {
      if (s[j].d === null) break;
      const gain = sign * (s[j].d! - s[b].d!);
      if (gain >= 0.1) { b = j; idle = 0; }
      else if (gain < -0.4 || ++idle > hz * 0.5) break;
    }
    // the movement starts when the player last left the far end of it: the last sample within 0.3 m of the
    // extreme on the starting side (hovering in place before setting off is not part of the movement either)
    let ext = found.a;
    for (let k = found.a; k <= found.b; k++) if (s[k].d !== null && sign * (s[k].d! - s[ext].d!) < 0) ext = k;
    let a = ext;
    for (let k = ext; k < found.b; k++) { if (s[k].d === null) continue; if (Math.abs(s[k].d! - s[ext].d!) <= 0.3) a = k; else break; }
    out.push({ dir: found.dir, a, b });
    i = b + 1;
  }
  return out;
}

function range(a: number, b: number) { const r: number[] = []; for (let i = a; i <= b; i++) r.push(i); return r; }
function mean(a: number[]) { return a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN; }
