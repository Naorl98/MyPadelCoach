// Second way of finding the racket, for ordinary hand-held photos: a busy room behind it, a hand on the grip, the
// racket filling the picture. Cutting the racket out of such a photo is not reliable, so nothing is cut out.
// Instead the general outline for the stated shape is slid over the photo until the outline of the HEAD sits on
// edges in the picture. The grip is ignored (a hand usually covers it) and is not given a photo later.
// Pure functions over pixels, so they are checked by tests.
import { presetProfile } from './model';

export type Shape = 'round' | 'teardrop' | 'diamond' | 'unknown' | null;

/** Edge strength of a small grey copy of the picture: horizontal and vertical change at every pixel. */
export function edges(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number) {
  const g0 = new Float32Array(w * h), g = new Float32Array(w * h);
  for (let i = 0; i < w * h; i++) g0[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // light smoothing: tile joints and fabric are not edges
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const xx = x + dx, yy = y + dy; if (xx >= 0 && yy >= 0 && xx < w && yy < h) { s += g0[yy * w + xx]; n++; } }
    g[y * w + x] = s / n;
  }
  const gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  let total = 0;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    gx[i] = (g[i + 1] - g[i - 1]) / 2; gy[i] = (g[i + w] - g[i - w]) / 2;
    total += Math.hypot(gx[i], gy[i]);
  }
  return { gx, gy, grey: g, mean: total / Math.max(1, (w - 2) * (h - 2)) };
}

/** Points along the outline of the head (not the grip), evenly spaced, with the outward direction at each. Model units: height 1, y up from the handle end. */
export function headContour(shape: Shape, aspect: number, n = 80, from = 0.44): { x: number; y: number; nx: number; ny: number }[] {
  const p = presetProfile(shape, aspect, 160), rows = p.xl.length;
  const line: [number, number][] = [];
  const r0 = Math.round(from * (rows - 1));
  for (let r = r0; r < rows; r++) line.push([p.xr[r], r / (rows - 1)]);
  for (let r = rows - 1; r >= r0; r--) line.push([p.xl[r], r / (rows - 1)]);
  const len = [0];
  for (let i = 1; i < line.length; i++) len.push(len[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const out: { x: number; y: number; nx: number; ny: number }[] = [];
  let j = 1;
  for (let k = 0; k < n; k++) {
    const d = (len[len.length - 1] * (k + 0.5)) / n;
    while (j < line.length - 1 && len[j] < d) j++;
    const a = line[j - 1], b = line[j], f = (d - len[j - 1]) / Math.max(1e-9, len[j] - len[j - 1]);
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    out.push({ x: a[0] + dx * f, y: a[1] + dy * f, nx: dy / l, ny: -dx / l }); // the line runs counter-clockwise (y up): this points outward
  }
  return out;
}

export interface FaceFit {
  /** Where the racket's long axis crosses its top, in picture pixels, and its full length (the grip may run out of the picture). */
  cx: number; top: number; height: number; aspect: number;
  /** Turn of the racket in the picture, radians, clockwise positive. */
  rot: number;
  /** How much stronger the picture's edges are under the outline than on average, and the share of the outline that sits on an edge. */
  score: number; cover: number;
  /** How alike the two halves of the head are, -1 to 1. */
  alike: number;
}
export interface FitFail { fail: 'no_outline'; score?: number; cover?: number; alike?: number }

const ASPECTS = [0.53, 0.57, 0.61];
const ROTS = [-0.1, 0, 0.1];
/** The turn is about a point 30% of the way down the racket: the middle of the head. */
export const PIVOT = 0.3;
export const MIN_SCORE = 2.5, MIN_COVER = 0.75, MIN_ALIKE = 0.55;
const POINTS = 80;

/** Slide the head outline over the picture, and keep the place where it sits on edges and the two halves inside it are alike. */
export function fitFace(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, shape: Shape): FaceFit | FitFail {
  const e = edges(rgba, w, h);
  if (e.mean < 0.05) return { fail: 'no_outline' };
  const cap = e.mean * 6, strongAt = e.mean * 1.5;
  // the outline for one size and turn, as whole-pixel offsets from the pivot with the outward direction at each point
  const place = (pts: ReturnType<typeof headContour>, H: number, rot: number) => {
    const c = Math.cos(rot), s = Math.sin(rot), n = pts.length;
    const dx = new Int16Array(n), dy = new Int16Array(n), sx = new Int8Array(n), sy = new Int8Array(n), nx = new Float32Array(n), ny = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const p = pts[i], mx = p.x * H, my = (1 - p.y) * H - H * PIVOT;
      dx[i] = Math.round(mx * c - my * s); dy[i] = Math.round(mx * s + my * c);
      nx[i] = p.nx * c + p.ny * s; ny[i] = p.nx * s - p.ny * c;
      sx[i] = Math.round(nx[i]); sy[i] = Math.round(ny[i]);
    }
    return { dx, dy, sx, sy, nx, ny, n };
  };
  let hits = 0;
  const measure = (o: ReturnType<typeof place>, cx: number, py: number) => {
    let sum = 0, inside = 0; hits = 0;
    for (let i = 0; i < o.n; i++) {
      const x = cx + o.dx[i], y = py + o.dy[i];
      if (x < 2 || y < 2 || x >= w - 2 || y >= h - 2) continue;
      inside++;
      const nx = o.nx[i], ny = o.ny[i], j = y * w + x, j1 = j + o.sy[i] * w + o.sx[i], j2 = j - o.sy[i] * w - o.sx[i];
      // an edge that runs along the outline changes ACROSS it; a neighbouring pixel may carry it when the head differs a little
      const v = Math.max(Math.abs(e.gx[j] * nx + e.gy[j] * ny), 0.9 * Math.abs(e.gx[j1] * nx + e.gy[j1] * ny), 0.9 * Math.abs(e.gx[j2] * nx + e.gy[j2] * ny));
      sum += v < cap ? v : cap;
      if (v > strongAt) hits++;
    }
    return inside < o.n * 0.75 ? -1 : sum / o.n; // a head that leaves the picture cannot be placed
  };
  // A racket face is the same on both sides of its long axis (artwork, holes); a room is not.
  const profiles = new Map<number, ReturnType<typeof presetProfile>>();
  const alike = (cx: number, top: number, H: number, rot: number, a: number) => {
    let p = profiles.get(a); if (!p) { p = presetProfile(shape, a, 40); profiles.set(a, p); }
    const c = Math.cos(rot), s = Math.sin(rot), py = top + H * PIVOT, rows = p.xl.length;
    let n = 0, sl = 0, sr = 0, sll = 0, srr = 0, slr = 0;
    for (let r = Math.round(rows * 0.48); r < rows - 1; r++) {
      const my = (1 - r / (rows - 1)) * H - H * PIVOT, half = p.xr[r] * H;
      for (let k = 1; k <= 6; k++) {
        const mx = (half * (k - 0.25)) / 6.5;
        const xr = Math.round(cx + mx * c - my * s), yr = Math.round(py + mx * s + my * c);
        const xl = Math.round(cx - mx * c - my * s), yl = Math.round(py - mx * s + my * c);
        if (xr < 0 || xl < 0 || xr >= w || xl >= w || yr < 0 || yl < 0 || yr >= h || yl >= h) continue;
        const L = e.grey[yl * w + xl], R = e.grey[yr * w + xr];
        n++; sl += L; sr += R; sll += L * L; srr += R * R; slr += L * R;
      }
    }
    if (n < 60) return 0;
    const cov = slr / n - (sl / n) * (sr / n), vl = sll / n - (sl / n) ** 2, vr = srr / n - (sr / n) ** 2;
    return vl < 1 || vr < 1 ? 0 : cov / Math.sqrt(vl * vr);
  };
  type Cand = { v: number; cx: number; top: number; W: number; a: number; rot: number };
  const cands: Cand[] = []; let floor = 0;
  const contours = ASPECTS.map((a) => headContour(shape, a, POINTS));
  const minW = Math.round(w * 0.4), maxW = Math.round(w * 1.12);
  // coarse pass over every position, size and small turn, keeping the candidates whose outline sits on edges
  for (let ai = 0; ai < ASPECTS.length; ai++) for (const rot of ROTS) for (let W = minW; W <= maxW; W += 4) {
    const H = W / ASPECTS[ai], o = place(contours[ai], H, rot), off = Math.round(H * PIVOT);
    for (let cx = Math.round(W * 0.4); cx <= w - W * 0.4; cx += 4) for (let top = -4; top <= h - W * 0.9; top += 4) {
      const v = measure(o, cx, top + off);
      if (v > floor) {
        cands.push({ v, cx, top, W, a: ASPECTS[ai], rot });
        if (cands.length > 600) { cands.sort((p, q) => q.v - p.v); cands.length = 300; floor = cands[299].v; }
      }
    }
  }
  if (!cands.length) return { fail: 'no_outline' };
  // then the candidate whose two halves are also alike; a larger racket is preferred a little, because the head's own
  // artwork has outlines too, inside the real one
  const total = (v: number, sym: number, W: number) => v * (0.3 + 0.7 * Math.max(0, sym)) * (0.75 + 0.25 * Math.min(1, W / w));
  let best: Cand = { v: -1, cx: 0, top: 0, W: 0, a: 0, rot: 0 };
  for (const k of cands) { const v = total(k.v, alike(k.cx, k.top, k.W / k.a, k.rot, k.a), k.W); if (v > best.v) best = { ...k, v }; }
  if (best.v <= 0) return { fail: 'no_outline' };
  const fine = { ...best };
  for (const a of [best.a - 0.02, best.a, best.a + 0.02]) {
    const pts = headContour(shape, a, POINTS);
    for (const rot of [best.rot - 0.05, best.rot, best.rot + 0.05]) for (let W = best.W - 3; W <= best.W + 3; W++) {
      const H = W / a, o = place(pts, H, rot), off = Math.round(H * PIVOT);
      for (let cx = best.cx - 3; cx <= best.cx + 3; cx++) for (let top = best.top - 3; top <= best.top + 3; top++) {
        const m = measure(o, cx, top + off); if (m <= 0) continue;
        const v = total(m, alike(cx, top, H, rot, a), W);
        if (v > fine.v) Object.assign(fine, { v, cx, top, W, a, rot });
      }
    }
  }
  const H = fine.W / fine.a;
  const raw = measure(place(headContour(shape, fine.a, POINTS), H, fine.rot), fine.cx, fine.top + Math.round(H * PIVOT));
  const fit: FaceFit = { cx: fine.cx, top: fine.top, height: H, aspect: fine.a, rot: fine.rot, score: raw / e.mean, cover: hits / POINTS, alike: alike(fine.cx, fine.top, H, fine.rot, fine.a) };
  if (fit.score < MIN_SCORE || fit.cover < MIN_COVER || fit.alike < MIN_ALIKE) return { fail: 'no_outline', score: fit.score, cover: fit.cover, alike: fit.alike };
  return fit;
}

export interface BarFit {
  /** The racket's edge seen side-on: its middle line, its width (the racket's thickness), where it starts, and its full length, in picture pixels. */
  cx: number; width: number; top: number; length: number;
  score: number; cover: number;
}
export const MIN_BAR_SCORE = 2.4, MIN_BAR_COVER = 0.6;

/**
 * An edge photo: an upright bar, darker or lighter than what is on BOTH sides of it. `ratio` is the bar's width over
 * its length. For a side edge (the racket's thickness over its length) only the upper half is judged, because a hand
 * holds the rest; for the top edge (thickness over the head's width) the whole bar is, and it must end at both ends.
 */
export function fitBar(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, ratio = 0.084, whole = false): BarFit | FitFail {
  const e = edges(rgba, w, h);
  if (e.mean < 0.05) return { fail: 'no_outline' };
  const cap = e.mean * 6;
  let best = { v: -1, raw: 0, cx: 0, bw: 0, top: 0, cover: 0 };
  const minB = Math.max(4, Math.round(w * 0.07)), maxB = Math.round(w * 0.3);
  const cross = (y: number, xl: number, xr: number) => {
    if (y < 1 || y >= h - 1) return 0;
    let s = 0, m = 0;
    for (let x = xl + 1; x < xr; x++) { s += Math.min(cap, Math.max(Math.abs(e.gy[y * w + x]), Math.abs(e.gy[(y + 1) * w + x]), Math.abs(e.gy[(y - 1) * w + x]))); m++; }
    return s / Math.max(1, m);
  };
  for (let bw = minB; bw <= maxB; bw++) {
    const full = bw / ratio, L = Math.round(whole ? full : full * 0.5);
    for (let top = 2; top <= h * 0.5; top += 2) {
      if (top + L > h - 2) break;
      for (let cx = Math.round(w * 0.25); cx <= w * 0.75; cx++) {
        const xl = Math.round(cx - bw / 2), xr = Math.round(cx + bw / 2);
        if (xl < 2 || xr > w - 3) continue;
        let sum = 0, hit = 0, n = 0;
        for (let y = top + 2; y < top + L - (whole ? 2 : 0); y += 2) {
          const a = e.gx[y * w + xl], b = e.gx[y * w + xr];
          // the two sides must change in opposite directions: into the bar on one side, out of it on the other
          const v = a * b < 0 ? Math.min(Math.abs(a), Math.abs(b)) : 0;
          sum += Math.min(v, cap); n++;
          if (v > e.mean * 1.2) hit++;
        }
        const ends = whole ? Math.min(cross(top, xl, xr), cross(top + L, xl, xr)) : cross(top, xl, xr); // the bar must END there
        const raw = (sum / n) * 0.75 + ends * 0.25;
        // the racket's edge has pinstripes that run along it: of two pairs of lines, the outer pair is the racket
        const v = raw * Math.pow(bw / minB, 0.6);
        if (v > best.v) best = { v, raw, cx, bw, top, cover: hit / n };
      }
    }
  }
  if (best.v <= 0) return { fail: 'no_outline' };
  const fit: BarFit = { cx: best.cx, width: best.bw, top: best.top, length: best.bw / ratio, score: best.raw / e.mean, cover: best.cover };
  if (fit.score < MIN_BAR_SCORE || fit.cover < MIN_BAR_COVER) return { fail: 'no_outline', score: fit.score, cover: fit.cover };
  return fit;
}

/** The same picture with rows and columns swapped, so a bar that lies across the picture can be looked for as an upright one. */
export function transpose(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = (y * w + x) * 4, j = (x * h + y) * 4; out[j] = rgba[i]; out[j + 1] = rgba[i + 1]; out[j + 2] = rgba[i + 2]; out[j + 3] = rgba[i + 3]; }
  return out;
}
