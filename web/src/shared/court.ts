// Manual court calibration: a floor homography (plus one radial distortion term when enough landmarks
// are marked) fitted to landmarks the user marks on one frame. Shared by the browser (live preview) and
// the Worker (which re-validates before saving and re-projects the stored tracks).
//
// Court coordinates (metres), same convention as the media service: x in [0, 10] left -> right as seen
// from the camera end, y in [0, 20] from the far back wall (0) to the back wall nearest the camera (20).
// Net at y = 10, service lines at y = 3.05 and y = 16.95, centre line at x = 5.

export const COURT_W = 10, COURT_L = 20, NET_Y = 10, SERVICE_FAR = 3.05, SERVICE_NEAR = 16.95;

/** Floor landmarks a user can mark. Ids are stable (stored); rows run far -> near, columns left -> right. */
export const LANDMARKS = [
  { id: 'far_l', x: 0, y: 0 }, { id: 'far_r', x: 10, y: 0 },
  { id: 'fs_l', x: 0, y: SERVICE_FAR }, { id: 'fs_c', x: 5, y: SERVICE_FAR }, { id: 'fs_r', x: 10, y: SERVICE_FAR },
  { id: 'net_l', x: 0, y: NET_Y }, { id: 'net_c', x: 5, y: NET_Y }, { id: 'net_r', x: 10, y: NET_Y },
  { id: 'ns_l', x: 0, y: SERVICE_NEAR }, { id: 'ns_c', x: 5, y: SERVICE_NEAR }, { id: 'ns_r', x: 10, y: SERVICE_NEAR },
  { id: 'near_l', x: 0, y: COURT_L }, { id: 'near_r', x: 10, y: COURT_L },
] as const;
export type LandmarkId = (typeof LANDMARKS)[number]['id'];
const LM = new Map<string, { x: number; y: number }>(LANDMARKS.map((l) => [l.id, l]));

/** Court outline and painted lines, as court-space segments. */
export const COURT_SEGMENTS: [[number, number], [number, number]][] = [
  [[0, 0], [10, 0]], [[0, 20], [10, 20]], [[0, 0], [0, 20]], [[10, 0], [10, 20]],
  [[0, SERVICE_FAR], [10, SERVICE_FAR]], [[0, SERVICE_NEAR], [10, SERVICE_NEAR]], [[5, SERVICE_FAR], [5, SERVICE_NEAR]], [[0, NET_Y], [10, NET_Y]],
];

export const MIN_POINTS = 5; // four fix the transform exactly; the fifth is what makes a check possible
export const K1_MIN_POINTS = 7; // lens distortion is estimated only when every hold-out fit still has 6 points
/** Positions are trusted this far (m, along the court) beyond the marked landmarks, not further. */
export const SUPPORT_MARGIN_M = 3.5;
const K1_RANGE = [-0.5, 1.2]; // barrel (wide-angle) lenses need clearly positive values
const HOLDOUT_OK_M = 0.6; // a held-out landmark must be predicted this close on the court ...
const HOLDOUT_OK_FRAC = 0.012; // ... or within marking precision in the image (fraction of the longer side),
const HOLDOUT_MAX_M = 1.0; // which far from the camera is worth more metres, but never more than this

export interface MarkedPoint { id: string; x: number; y: number } // image pixels of the playback frame
type Mat3 = number[][];
export interface CourtModel { w: number; h: number; k1: number; H: Mat3; Hinv: Mat3 }

export type CalibrationProblem =
  | 'too_few' | 'unknown_landmark' | 'duplicate' | 'outside_frame' | 'too_close' | 'collinear' | 'narrow'
  | 'mirrored' | 'behind_camera' | 'unverifiable' | 'misaligned';

export interface HoldOut { id: string; errPx: number; errM: number; ok: boolean }
export interface CalibrationCheck {
  n: number;
  fitPx: number; // mean residual on the fitted points (not evidence of accuracy on its own)
  holdOut: HoldOut[]; // each landmark predicted from a fit that did not use it
  maxHoldOutM: number;
  maxHoldOutPx: number;
}
export interface Solved {
  ok: boolean;
  problem: CalibrationProblem | null;
  landmark: string | null; // the landmark to look at again, when one stands out
  model: CourtModel | null; // present whenever a transform could be fitted (for the preview), even if rejected
  check: CalibrationCheck | null;
  /** Court-y span in which positions are trusted: marked landmarks plus a margin. */
  support: [number, number] | null;
}

// --- linear algebra -------------------------------------------------------------------------------

function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-11) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      if (f) for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((r, i) => r[n] / r[i]);
}

function mul(A: Mat3, B: Mat3): Mat3 {
  return A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
}

function inv3(m: Mat3): Mat3 | null {
  const [a, b, c] = m[0], [d, e, f] = m[1], [g, h, i] = m[2];
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (!isFinite(det) || Math.abs(det) < 1e-14) return null;
  return [[A / det, (c * h - b * i) / det, (b * f - c * e) / det], [B / det, (a * i - c * g) / det, (c * d - a * f) / det], [C / det, (b * g - a * h) / det, (a * e - b * d) / det]];
}

/** Normalising transform (Hartley): centroid to the origin, mean distance sqrt(2). */
function normaliser(p: number[][]): Mat3 {
  const n = p.length;
  const cx = p.reduce((s, q) => s + q[0], 0) / n, cy = p.reduce((s, q) => s + q[1], 0) / n;
  const d = p.reduce((s, q) => s + Math.hypot(q[0] - cx, q[1] - cy), 0) / n || 1;
  const k = Math.SQRT2 / d;
  return [[k, 0, -k * cx], [0, k, -k * cy], [0, 0, 1]];
}

const ap = (H: Mat3, x: number, y: number): [number, number, number] => {
  const w = H[2][0] * x + H[2][1] * y + H[2][2];
  return [(H[0][0] * x + H[0][1] * y + H[0][2]) / w, (H[1][0] * x + H[1][1] * y + H[1][2]) / w, w];
};

/** Least-squares homography src -> dst (>= 4 pairs). */
function homography(src: number[][], dst: number[][]): Mat3 | null {
  const Ts = normaliser(src), Td = normaliser(dst);
  const A: number[][] = Array.from({ length: 8 }, () => Array(8).fill(0));
  const b: number[] = Array(8).fill(0);
  for (let i = 0; i < src.length; i++) {
    const [x, y] = ap(Ts, src[i][0], src[i][1]), [u, v] = ap(Td, dst[i][0], dst[i][1]);
    const rows = [[x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]];
    for (const r of rows) for (let j = 0; j < 8; j++) {
      b[j] += r[j] * r[8];
      for (let k = 0; k < 8; k++) A[j][k] += r[j] * r[k];
    }
  }
  const h = solveLinear(A, b);
  if (!h) return null;
  const Hn: Mat3 = [[h[0], h[1], h[2]], [h[3], h[4], h[5]], [h[6], h[7], 1]];
  const Tdi = inv3(Td);
  return Tdi && mul(mul(Tdi, Hn), Ts);
}

// --- lens model (one radial term, same form as the media service) --------------------------------

function undistort(w: number, h: number, k1: number, x: number, y: number): [number, number] {
  const n = Math.max(w, h), xn = (x - w / 2) / n, yn = (y - h / 2) / n;
  const f = 1 + k1 * (xn * xn + yn * yn);
  return [xn * f * n + w / 2, yn * f * n + h / 2];
}

function distort(w: number, h: number, k1: number, x: number, y: number): [number, number] {
  if (!k1) return [x, y];
  const n = Math.max(w, h), xu = (x - w / 2) / n, yu = (y - h / 2) / n;
  let xd = xu, yd = yu;
  for (let i = 0; i < 20; i++) { const f = 1 + k1 * (xd * xd + yd * yd); xd = xu / f; yd = yu / f; }
  return [xd * n + w / 2, yd * n + h / 2];
}

/** Court position (m) of an image point, or null when the point is on or beyond the floor's horizon. */
export function imageToCourt(m: CourtModel, x: number, y: number): [number, number] | null {
  const [ux, uy] = undistort(m.w, m.h, m.k1, x, y);
  const [X, Y, wq] = ap(m.Hinv, ux, uy);
  // points in front of the camera share the sign of the denominator with the court centre
  const [cu, cv] = ap(m.H, 5, 10);
  const ref = ap(m.Hinv, cu, cv)[2];
  if (!isFinite(X) || !isFinite(Y) || wq * ref <= 0) return null;
  return [X, Y];
}

/** Image position of a court point, or null when it lies behind the camera. */
export function courtToImage(m: CourtModel, X: number, Y: number): [number, number] | null {
  const [u, v, wq] = ap(m.H, X, Y);
  if (!(wq * ap(m.H, 5, 10)[2] > 0) || !isFinite(u) || !isFinite(v)) return null;
  return distort(m.w, m.h, m.k1, u, v);
}

/** Court lines as image polylines, clipped to what is in front of the camera and near the frame. */
export function courtPolylines(m: CourtModel, samples = 32): number[][][] {
  const out: number[][][] = [];
  const pad = Math.max(m.w, m.h);
  for (const [[x0, y0], [x1, y1]] of COURT_SEGMENTS) {
    let cur: number[][] = [];
    for (let i = 0; i <= samples; i++) {
      const s = i / samples;
      const p = courtToImage(m, x0 + (x1 - x0) * s, y0 + (y1 - y0) * s);
      if (p && p[0] > -pad && p[0] < m.w + pad && p[1] > -pad && p[1] < m.h + pad) cur.push([Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
      else { if (cur.length > 1) out.push(cur); cur = []; }
    }
    if (cur.length > 1) out.push(cur);
  }
  return out;
}

export function modelFrom(w: number, h: number, k1: number, H: Mat3): CourtModel | null {
  const Hinv = inv3(H);
  return Hinv && { w, h, k1, H, Hinv };
}

// --- fitting ---------------------------------------------------------------------------------------

function fitFixedK1(w: number, h: number, k1: number, pts: MarkedPoint[]): { model: CourtModel; rms: number } | null {
  const src = pts.map((p) => [LM.get(p.id)!.x, LM.get(p.id)!.y]);
  const dst = pts.map((p) => undistort(w, h, k1, p.x, p.y));
  const H = homography(src, dst);
  const model = H && modelFrom(w, h, k1, H);
  if (!model) return null;
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const [u, v] = ap(H!, src[i][0], src[i][1]);
    s += (u - dst[i][0]) ** 2 + (v - dst[i][1]) ** 2;
  }
  return { model, rms: Math.sqrt(s / pts.length) };
}

/** Fit to exactly these points. The lens term is estimated only when `withK1` and there are >= 6 of them. */
function fit(w: number, h: number, pts: MarkedPoint[], withK1: boolean): { model: CourtModel; rms: number } | null {
  if (!withK1 || pts.length < 6) return fitFixedK1(w, h, 0, pts);
  let lo = K1_RANGE[0], hi = K1_RANGE[1];
  const cost = (k: number) => fitFixedK1(w, h, k, pts)?.rms ?? Infinity;
  const g = (Math.sqrt(5) - 1) / 2;
  let a = hi - g * (hi - lo), b = lo + g * (hi - lo), fa = cost(a), fb = cost(b);
  for (let i = 0; i < 40; i++) {
    if (fa < fb) { hi = b; b = a; fb = fa; a = hi - g * (hi - lo); fa = cost(a); }
    else { lo = a; a = b; fa = fb; b = lo + g * (hi - lo); fb = cost(b); }
  }
  const best = fitFixedK1(w, h, (lo + hi) / 2, pts);
  const plain = fitFixedK1(w, h, 0, pts);
  // keep the simpler model unless the lens term clearly explains the marks better
  return best && plain && best.rms < plain.rms * 0.7 ? best : plain;
}

function area2(a: number[], b: number[], c: number[]) { return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]); }

/** True when the points contain four with no three on one line (what a homography needs). */
function wellSpread(p: number[][], minArea: number): boolean {
  const n = p.length;
  for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) for (let c = b + 1; c < n; c++) for (let d = c + 1; d < n; d++) {
    const q = [p[a], p[b], p[c], p[d]];
    if ([[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]].every(([i, j, k]) => Math.abs(area2(q[i], q[j], q[k])) > minArea)) return true;
  }
  return false;
}

/**
 * Validate marked landmarks and fit the court model.
 *
 * Accuracy is judged by hold-out: each landmark is predicted from a fit that did not see it. The residual
 * on the fitted points is reported but never used as proof (four points always fit exactly).
 */
export function solveCalibration(w: number, h: number, points: MarkedPoint[]): Solved {
  const fail = (problem: CalibrationProblem, landmark: string | null = null, model: CourtModel | null = null, check: CalibrationCheck | null = null): Solved =>
    ({ ok: false, problem, landmark, model, check, support: null });
  for (const p of points) {
    if (!LM.has(p.id)) return fail('unknown_landmark', p.id);
    if (!(p.x >= 0 && p.x <= w && p.y >= 0 && p.y <= h)) return fail('outside_frame', p.id);
  }
  if (new Set(points.map((p) => p.id)).size !== points.length) return fail('duplicate');
  const minGap = 0.02 * Math.max(w, h);
  for (let i = 0; i < points.length; i++) for (let j = 0; j < i; j++) {
    if (Math.hypot(points[i].x - points[j].x, points[i].y - points[j].y) < minGap) return fail('too_close', points[i].id);
  }
  if (points.length < 4) return fail('too_few');
  const court = points.map((p) => [LM.get(p.id)!.x, LM.get(p.id)!.y]);
  const img = points.map((p) => [p.x, p.y]);
  if (!wellSpread(court, 2) || !wellSpread(img, 0.002 * w * h)) return fail('collinear');

  const withK1 = points.length >= K1_MIN_POINTS;
  const full = fit(w, h, points, withK1);
  if (!full) return fail('collinear');
  const m = full.model;
  // every marked landmark must be in front of the camera, and the floor must be seen from above:
  // a mirrored labelling (left/right swapped) flips the orientation of the mapping
  const ref = ap(m.H, 5, 10)[2];
  for (let i = 0; i < points.length; i++) {
    const [X, Y] = court[i];
    if (!(ap(m.H, X, Y)[2] * ref > 0)) return fail('behind_camera', points[i].id);
    const e = 0.05;
    const p0 = ap(m.H, X, Y), px = ap(m.H, X + e, Y), py = ap(m.H, X, Y + e);
    const det = (px[0] - p0[0]) * (py[1] - p0[1]) - (px[1] - p0[1]) * (py[0] - p0[0]);
    if (!(det > 0)) return fail('mirrored', null);
  }
  const ys = court.map((c) => c[1]), xs = court.map((c) => c[0]);
  const spanY = Math.max(...ys) - Math.min(...ys), spanX = Math.max(...xs) - Math.min(...xs);
  const support: [number, number] = [Math.max(0, Math.min(...ys) - SUPPORT_MARGIN_M), Math.min(COURT_L, Math.max(...ys) + SUPPORT_MARGIN_M)];

  // hold-out: predict each landmark from the others
  const holdOut: HoldOut[] = [];
  const tolPx = HOLDOUT_OK_FRAC * Math.max(w, h);
  if (points.length > 4) {
    for (let i = 0; i < points.length; i++) {
      const rest = points.filter((_, j) => j !== i);
      if (!wellSpread(rest.map((p) => [LM.get(p.id)!.x, LM.get(p.id)!.y]), 2) || !wellSpread(rest.map((p) => [p.x, p.y]), 0.002 * w * h)) continue;
      const f = fit(w, h, rest, withK1);
      if (!f) continue;
      const pi = courtToImage(f.model, court[i][0], court[i][1]);
      const pc = imageToCourt(f.model, points[i].x, points[i].y);
      const errPx = pi ? Math.hypot(pi[0] - points[i].x, pi[1] - points[i].y) : Infinity;
      const errM = pc ? Math.hypot(pc[0] - court[i][0], pc[1] - court[i][1]) : Infinity;
      holdOut.push({ id: points[i].id, errPx: r1(errPx), errM: r2(errM), ok: errM <= HOLDOUT_OK_M || (errPx <= tolPx && errM <= HOLDOUT_MAX_M) });
    }
  }
  const check: CalibrationCheck = {
    n: points.length, fitPx: r1(full.rms), holdOut,
    maxHoldOutM: holdOut.length ? Math.max(...holdOut.map((x) => x.errM)) : 0,
    maxHoldOutPx: holdOut.length ? Math.max(...holdOut.map((x) => x.errPx)) : 0,
  };
  if (points.length < MIN_POINTS) return fail('too_few', null, m, check);
  if (spanY < 6 || spanX < 5) return fail('narrow', null, m, check);
  if (holdOut.length < 2) return fail('unverifiable', null, m, check);
  const bad = holdOut.filter((x) => !x.ok).sort((a, b) => b.errM - a.errM);
  if (bad.length) return fail('misaligned', bad[0].id, m, check);
  return { ok: true, problem: null, landmark: null, model: m, check, support };
}

const r1 = (v: number) => (isFinite(v) ? Math.round(v * 10) / 10 : 9999);
const r2 = (v: number) => (isFinite(v) ? Math.round(v * 100) / 100 : 9999);

// --- stored calibration and its application to tracks ---------------------------------------------

/** One saved manual calibration. It applies to one static camera segment only. */
export interface ManualCalibration {
  start: number; end: number; // the static camera segment it is valid for (s)
  t: number; // time of the frame the landmarks were marked on
  w: number; h: number; k1: number; H: Mat3;
  points: MarkedPoint[];
  check: CalibrationCheck;
  support: [number, number];
  savedAt: number;
}

type Row = [number, number, number, number, number, number, number | null, number | null, number];

/** Re-project one track row's foot point (bottom centre of the box) with a manual calibration, in place. */
export function projectRow(m: CourtModel, support: [number, number], r: Row): void {
  const c = imageToCourt(m, (r[1] + r[3]) / 2, r[4]);
  const ok = !!c && c[0] >= -1.5 && c[0] <= 11.5 && c[1] >= -1.5 && c[1] <= 21.5 && c[1] >= support[0] - 0.3 && c[1] <= support[1] + 0.3;
  r[6] = ok ? Math.round(c![0] * 100) / 100 : null;
  r[7] = ok ? Math.round(c![1] * 100) / 100 : null;
  r[8] = (r[8] & ~4) | (ok ? 4 : 0);
}

export const inSegment = (c: { start: number; end: number }, t: number) => t >= c.start - 0.26 && t <= c.end + 0.26;
