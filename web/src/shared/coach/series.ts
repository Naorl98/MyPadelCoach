import type { AnalysisInput, Identity, Role, TrackRow } from './types';

export const NET_Y = 10;
export const NET_ZONE_M = 4.5; // within 4.5 m of the net = "net position"
export const BACK_ZONE_M = 6.5; // >= 6.5 m from the net = back/defence (service line is 6.95 m)

export interface Sample {
  t: number;
  x: number | null; // court x (m), camera left -> right
  y: number | null; // court y (m)
  d: number | null; // distance from the net (m)
  lat: number | null; // lateral position from the player's own perspective, 0 = own left wall, 10 = own right wall
  seen: boolean; // detected at all (image space)
  cut: boolean; // feet cut by the frame edge (court position unknown)
}

export interface RoleSeries {
  role: Role;
  samples: Sample[];
}

/** Resample a role's tracks onto a regular grid [start, end] at hz. Court values only where flags&4. */
export function buildSeries(input: AnalysisInput, ids: number[], start: number, end: number, hz: number, role: Role): RoleSeries {
  const rows: TrackRow[] = [];
  for (const tr of input.tracks) if (ids.includes(tr.id)) for (const r of tr.frames) if (r[0] >= start - 0.5 && r[0] <= end + 0.5) rows.push(r);
  rows.sort((a, b) => a[0] - b[0]);
  const step = 1 / hz;
  const srcStep = Math.max(step, 1 / (input.sampling_hz > 0 ? input.sampling_hz : hz));
  const n = Math.max(0, Math.floor((end - start) * hz + 1e-6) + 1);
  const samples: Sample[] = [];
  let j = 0;
  for (let i = 0; i < n; i++) {
    const t = round(start + i * step, 3);
    while (j < rows.length - 1 && rows[j + 1][0] <= t + step / 2) j++;
    // nearest row within ~half a source interval (a little more to tolerate jitter). The tolerance follows the
    // rate the video was actually tracked at: full matches are tracked at 5 Hz but analysed on this 10 Hz grid.
    let best: TrackRow | null = null;
    let bd = 0.75 * srcStep + 1e-6;
    for (let k = Math.max(0, j - 3); k < Math.min(rows.length, j + 4); k++) {
      const dt = Math.abs(rows[k][0] - t);
      // two fragments of the same person can overlap for a moment (one of them is then usually a shadow or a
      // half-hidden box): at the same instant the more confident detection wins
      if (dt < bd - 1e-6 || (dt <= bd + 1e-6 && (!best || rows[k][5] > best[5]))) { bd = Math.min(bd, dt); best = rows[k]; }
    }
    if (!best) { samples.push({ t, x: null, y: null, d: null, lat: null, seen: false, cut: false }); continue; }
    const valid = (best[8] & 4) !== 0 && best[6] !== null && best[7] !== null;
    const cut = (best[8] & 1) !== 0;
    samples.push({ t, x: valid ? best[6] : null, y: valid ? best[7] : null, d: null, lat: null, seen: true, cut });
  }
  smooth(samples);
  return { role, samples };
}

/** 5-sample median on court coordinates (removes single-frame box jitter); keeps gaps as gaps. */
function smooth(s: Sample[]) {
  const xs = s.map((v) => v.x), ys = s.map((v) => v.y);
  for (let i = 0; i < s.length; i++) {
    if (xs[i] === null) continue;
    const wx: number[] = [], wy: number[] = [];
    for (let k = i - 2; k <= i + 2; k++) if (k >= 0 && k < s.length && xs[k] !== null) { wx.push(xs[k]!); wy.push(ys[k]!); }
    s[i].x = median(wx);
    s[i].y = median(wy);
  }
}

/** Fill derived fields given the team's side. Far team faces the camera, so their left/right is mirrored. */
export function deriveSide(series: RoleSeries, side: 'near' | 'far') {
  for (const s of series.samples) {
    if (s.x === null || s.y === null) continue;
    s.d = Math.abs(s.y - NET_Y);
    s.lat = side === 'near' ? s.x : 10 - s.x;
  }
}

export function teamSide(series: RoleSeries): 'near' | 'far' | null {
  const ys = series.samples.filter((s) => s.y !== null).map((s) => s.y!);
  if (ys.length < 3) return null;
  return median(ys) >= NET_Y ? 'near' : 'far';
}

export function coverage(series: RoleSeries): number {
  if (!series.samples.length) return 0;
  return series.samples.filter((s) => s.d !== null).length / series.samples.length;
}

export function median(a: number[]): number {
  if (!a.length) return NaN;
  const b = [...a].sort((x, y) => x - y);
  const m = b.length >> 1;
  return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
}

export function round(v: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** Contiguous runs where pred(i) is true, as [startIndex, endIndex] inclusive; short gaps (<= maxGap samples) are bridged. */
export function runs(n: number, pred: (i: number) => boolean, maxGap = 2): [number, number][] {
  const out: [number, number][] = [];
  let s = -1, lastTrue = -1;
  for (let i = 0; i < n; i++) {
    if (pred(i)) {
      if (s < 0) s = i;
      lastTrue = i;
    } else if (s >= 0 && i - lastTrue > maxGap) {
      out.push([s, lastTrue]);
      s = -1;
    }
  }
  if (s >= 0) out.push([s, lastTrue]);
  return out;
}
