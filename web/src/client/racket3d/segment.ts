// Finding the racket in a listing photo. Pure functions over pixel arrays, so they run in tests without a browser.
//
// The result is used ONLY to build the approximate 3D preview: where the racket is in the photo, which way up it
// is, and its outline. Nothing here changes the photo itself; the buyer always has the original one tap away.
// When a photo cannot be read with confidence the answer is "not usable", and the preview shows neutral material
// there (or is not offered at all) rather than a guess.

export interface Mask { w: number; h: number; d: Uint8Array }
export interface Box { x0: number; y0: number; x1: number; y1: number } // x1, y1 exclusive

const BORDER = 2;

/** The object in the picture: everything that is not connected to the picture's border through background-like pixels. */
export function objectMask(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): { mask: Mask; area: number; touch: number } {
  const n = w * h;
  // --- a model of the background: three colours taken from the border ring
  const ring: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (x < BORDER || y < BORDER || x >= w - BORDER || y >= h - BORDER) ring.push(y * w + x);
  const lum = (i: number) => rgba[i * 4] * 0.3 + rgba[i * 4 + 1] * 0.59 + rgba[i * 4 + 2] * 0.11;
  const sorted = ring.slice().sort((a, b) => lum(a) - lum(b));
  const K = 3;
  const c = new Float32Array(K * 3);
  for (let k = 0; k < K; k++) { const i = sorted[Math.floor(((k + 0.5) / K) * sorted.length)]; c[k * 3] = rgba[i * 4]; c[k * 3 + 1] = rgba[i * 4 + 1]; c[k * 3 + 2] = rgba[i * 4 + 2]; }
  const near = (i: number) => {
    let best = 0, bd = Infinity;
    for (let k = 0; k < K; k++) { const dr = rgba[i * 4] - c[k * 3], dg = rgba[i * 4 + 1] - c[k * 3 + 1], db = rgba[i * 4 + 2] - c[k * 3 + 2]; const d = dr * dr + dg * dg + db * db; if (d < bd) { bd = d; best = k; } }
    return [best, Math.sqrt(bd)] as const;
  };
  const spread = new Float32Array(K);
  for (let it = 0; it < 6; it++) {
    const s = new Float32Array(K * 3), cnt = new Float32Array(K), sd = new Float32Array(K);
    for (const i of ring) { const [k, d] = near(i); s[k * 3] += rgba[i * 4]; s[k * 3 + 1] += rgba[i * 4 + 1]; s[k * 3 + 2] += rgba[i * 4 + 2]; cnt[k]++; sd[k] += d; }
    for (let k = 0; k < K; k++) if (cnt[k]) { c[k * 3] = s[k * 3] / cnt[k]; c[k * 3 + 1] = s[k * 3 + 1] / cnt[k]; c[k * 3 + 2] = s[k * 3 + 2] / cnt[k]; spread[k] = sd[k] / cnt[k]; }
  }
  // --- distance of every pixel from that model, and a threshold between "background" and "something else"
  const dist = new Uint8Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) { const d = Math.min(255, Math.round(near(i)[1])); dist[i] = d; hist[d]++; }
  let sum = 0; for (let v = 0; v < 256; v++) sum += v * hist[v];
  let wB = 0, sB = 0, best = 0, otsu = 40;
  for (let v = 0; v < 256; v++) {
    wB += hist[v]; if (!wB) continue; const wF = n - wB; if (!wF) break; sB += v * hist[v];
    const mB = sB / wB, mF = (sum - sB) / wF, between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) { best = between; otsu = v; }
  }
  const thr = Math.min(90, Math.max(otsu, 16, 3 * Math.max(spread[0], spread[1], spread[2])));
  // --- background = what the border reaches through background-coloured pixels (so holes in the racket stay inside it)
  const bg = new Uint8Array(n);
  const q = new Int32Array(n); let qh = 0, qt = 0;
  for (const i of ring) if (dist[i] < thr && !bg[i]) { bg[i] = 1; q[qt++] = i; }
  while (qh < qt) {
    const i = q[qh++], x = i % w, y = (i - x) / w;
    if (x > 0 && !bg[i - 1] && dist[i - 1] < thr) { bg[i - 1] = 1; q[qt++] = i - 1; }
    if (x < w - 1 && !bg[i + 1] && dist[i + 1] < thr) { bg[i + 1] = 1; q[qt++] = i + 1; }
    if (y > 0 && !bg[i - w] && dist[i - w] < thr) { bg[i - w] = 1; q[qt++] = i - w; }
    if (y < h - 1 && !bg[i + w] && dist[i + w] < thr) { bg[i + w] = 1; q[qt++] = i + w; }
  }
  let obj: Uint8Array = new Uint8Array(n);
  for (let i = 0; i < n; i++) obj[i] = bg[i] ? 0 : 1;
  obj = morph(morph({ w, h, d: obj }, false), true).d; // drop specks
  // --- the largest connected piece
  const label = new Int32Array(n); let bestLabel = 0, bestSize = 0, next = 0;
  for (let s = 0; s < n; s++) {
    if (!obj[s] || label[s]) continue;
    const id = ++next; let size = 0; qh = 0; qt = 0; q[qt++] = s; label[s] = id;
    while (qh < qt) {
      const i = q[qh++], x = i % w, y = (i - x) / w; size++;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
        const j = Y * w + X; if (obj[j] && !label[j]) { label[j] = id; q[qt++] = j; }
      }
    }
    if (size > bestSize) { bestSize = size; bestLabel = id; }
  }
  const d = new Uint8Array(n); let touch = 0;
  for (let i = 0; i < n; i++) if (label[i] === bestLabel && bestLabel) { d[i] = 1; const x = i % w, y = (i - x) / w; if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touch++; }
  return { mask: { w, h, d }, area: bestSize / n, touch: touch / (2 * (w + h)) };
}

/** 3x3 dilation (grow = true) or erosion. */
export function morph(m: Mask, grow: boolean): Mask {
  const { w, h, d } = m, o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = grow ? 0 : 1;
    for (let dy = -1; dy <= 1 && v === (grow ? 0 : 1); dy++) for (let dx = -1; dx <= 1; dx++) {
      const X = x + dx, Y = y + dy; const s = X < 0 || Y < 0 || X >= w || Y >= h ? 0 : d[Y * w + X];
      if (grow ? s : !s) { v = grow ? 1 : 0; break; }
    }
    o[y * w + x] = v;
  }
  return { w, h, d: o };
}

/** Direction of the long axis, as an angle from the x axis (y grows downward), and how elongated the shape is. */
export function principalAxis(m: Mask): { angle: number; elongation: number } {
  let n = 0, mx = 0, my = 0;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.d[y * m.w + x]) { n++; mx += x; my += y; }
  if (!n) return { angle: 0, elongation: 1 };
  mx /= n; my /= n;
  let xx = 0, yy = 0, xy = 0;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.d[y * m.w + x]) { const dx = x - mx, dy = y - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
  const angle = 0.5 * Math.atan2(2 * xy, xx - yy);
  const t = Math.sqrt((xx - yy) * (xx - yy) + 4 * xy * xy);
  return { angle, elongation: Math.sqrt((xx + yy + t) / Math.max(1e-6, xx + yy - t)) };
}

/** The side of the square frame a picture is rotated in: every rotation of a w x h picture fits. */
export const frameSize = (w: number, h: number) => Math.ceil(Math.hypot(w, h));

/** The mask turned clockwise by `rot` radians about its centre, inside a frameSize square. A rigid turn: nothing is mirrored. */
export function rotateMask(m: Mask, rot: number): Mask {
  const D = frameSize(m.w, m.h), o = new Uint8Array(D * D), cs = Math.cos(rot), sn = Math.sin(rot);
  for (let Y = 0; Y < D; Y++) for (let X = 0; X < D; X++) {
    const px = X + 0.5 - D / 2, py = Y + 0.5 - D / 2;
    const sx = Math.floor(cs * px + sn * py + m.w / 2), sy = Math.floor(-sn * px + cs * py + m.h / 2);
    if (sx >= 0 && sy >= 0 && sx < m.w && sy < m.h && m.d[sy * m.w + sx]) o[Y * D + X] = 1;
  }
  return { w: D, h: D, d: o };
}

export function boxOf(m: Mask): Box | null {
  let x0 = m.w, y0 = m.h, x1 = -1, y1 = -1;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.d[y * m.w + x]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x0, y0, x1: x1 + 1, y1: y1 + 1 };
}

/** Left and right extent of the object in every row of the box (top row first), and how much of those spans is object. */
export function rowSpans(m: Mask, b: Box): { xl: Float32Array; xr: Float32Array; fill: number } {
  const rows = b.y1 - b.y0, xl = new Float32Array(rows), xr = new Float32Array(rows);
  let inside = 0, span = 0;
  for (let y = b.y0; y < b.y1; y++) {
    let l = -1, r = -1, c = 0;
    for (let x = b.x0; x < b.x1; x++) if (m.d[y * m.w + x]) { if (l < 0) l = x; r = x; c++; }
    xl[y - b.y0] = l < 0 ? NaN : l; xr[y - b.y0] = r < 0 ? NaN : r + 1;
    if (l >= 0) { inside += c; span += r + 1 - l; }
  }
  return { xl, xr, fill: span ? inside / span : 0 };
}

const norm = (a: number) => { let v = a % (2 * Math.PI); if (v > Math.PI) v -= 2 * Math.PI; if (v <= -Math.PI) v += 2 * Math.PI; return v; };
/** Tiny corrections are not worth resampling the photo for: within two degrees of a quarter turn is that quarter turn. */
const snap = (a: number) => { const qt = Math.round(a / (Math.PI / 2)) * (Math.PI / 2); return Math.abs(a - qt) < (2 * Math.PI) / 180 ? norm(qt) : norm(a); };

export type Kind = 'face' | 'side' | 'top';
export interface Found {
  /** 'outline': the silhouette itself is trusted. 'box': only where the racket is and how big. */
  tier: 'outline' | 'box';
  /** Clockwise turn (radians) that stands the racket upright (handle down), or lays the top edge flat. */
  rot: number;
  /** The racket's box inside the rotated frame, as fractions of the frame's side. */
  box: Box;
  /** The mask in the rotated frame (for the texture's cut-out). */
  mask: Mask;
  /** Faces only, tier 'outline': half-open spans per row, bottom (handle) row first, in units of the box height, centred on the box. */
  profile?: { xl: Float32Array; xr: Float32Array; aspect: number };
  aspect: number; // box width / box height, after the turn
}
export type Unusable = { fail: 'no_object' | 'cut_off' | 'too_small' | 'too_large' | 'wrong_proportions' | 'not_solid' | 'not_a_racket_outline' };

/**
 * Reads one photo. `prefer` is the turn that was found for the front photo: an edge-on photo cannot tell which
 * end is the handle, so it is assumed to have been taken the same way up as the front one.
 */
export function findRacket(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number, kind: Kind, prefer = 0): Found | Unusable {
  const { mask, area, touch } = objectMask(rgba, w, h);
  if (area < (kind === 'face' ? 0.04 : 0.008)) return { fail: area === 0 ? 'no_object' : 'too_small' };
  if (area > 0.8) return { fail: 'too_large' };
  if (touch > 0.02) return { fail: 'cut_off' }; // the racket leaves the picture, or the background was not understood
  const axis = principalAxis(mask);
  let rot: number;
  if (kind === 'top') {
    const a = norm(-axis.angle), b = norm(-axis.angle + Math.PI);
    rot = Math.abs(a) <= Math.abs(b) ? a : b; // lay the long axis flat, with the smaller turn
  } else {
    rot = Math.PI / 2 - axis.angle; // long axis vertical
    if (kind === 'side') { const a = norm(rot - prefer), b = norm(rot + Math.PI - prefer); if (Math.abs(b) < Math.abs(a)) rot += Math.PI; }
  }
  rot = snap(rot);
  let turned = rotateMask(mask, rot);
  let box = boxOf(turned);
  if (!box) return { fail: 'no_object' };
  let spans = rowSpans(turned, box);
  const widthAt = (s: typeof spans, from: number, to: number) => { let t = 0, c = 0; const R = s.xl.length; for (let r = Math.floor(from * R); r < Math.ceil(to * R); r++) if (!Number.isNaN(s.xl[r])) { t += s.xr[r] - s.xl[r]; c++; } return c ? t / c : 0; };
  if (kind === 'face' && widthAt(spans, 0, 0.2) < widthAt(spans, 0.8, 1)) { // the narrow end is the handle: it goes down
    rot = snap(rot + Math.PI); turned = rotateMask(mask, rot); box = boxOf(turned)!; spans = rowSpans(turned, box);
  }
  const bw = box.x1 - box.x0, bh = box.y1 - box.y0, aspect = bw / bh, D = turned.w;
  const frac: Box = { x0: box.x0 / D, y0: box.y0 / D, x1: box.x1 / D, y1: box.y1 / D };
  if (kind === 'side') {
    if (aspect < 1 / 20 || aspect > 1 / 5) return { fail: 'wrong_proportions' }; // a frame seen edge-on is 5 to 20 times longer than thick
    if (spans.fill < 0.75) return { fail: 'not_solid' };
    return { tier: 'box', rot, box: frac, mask: turned, aspect };
  }
  if (kind === 'top') {
    if (aspect < 3 || aspect > 14) return { fail: 'wrong_proportions' };
    if (spans.fill < 0.75) return { fail: 'not_solid' };
    return { tier: 'box', rot, box: frac, mask: turned, aspect };
  }
  if (aspect < 1 / 2.5 || aspect > 1 / 1.3) return { fail: 'wrong_proportions' }; // a padel racket is about 1.75 times longer than wide
  // does the silhouette look like a racket? head in the upper part, a clearly narrower handle below, no gaps, upright
  const R = spans.xl.length;
  let maxW = 0, maxRow = 0; const centres: number[] = [];
  for (let r = 0; r < R; r++) { if (Number.isNaN(spans.xl[r])) continue; const wd = spans.xr[r] - spans.xl[r]; if (wd > maxW) { maxW = wd; maxRow = r; } centres.push((spans.xl[r] + spans.xr[r]) / 2); }
  const handle = widthAt(spans, 0.82, 0.98) / maxW;
  const mean = centres.reduce((a, b) => a + b, 0) / centres.length;
  const drift = Math.sqrt(centres.reduce((a, b) => a + (b - mean) * (b - mean), 0) / centres.length) / maxW;
  const good = maxRow / R < 0.6 && handle > 0.06 && handle < 0.4 && spans.fill > 0.92 && drift < 0.06 && centres.length === R;
  if (!good) return spans.fill > 0.6 ? { tier: 'box', rot, box: frac, mask: turned, aspect } : { fail: 'not_a_racket_outline' };
  const xl = new Float32Array(R), xr = new Float32Array(R), cx = (box.x0 + box.x1) / 2;
  for (let r = 0; r < R; r++) { const src = R - 1 - r; xl[r] = (spans.xl[src] - cx) / bh; xr[r] = (spans.xr[src] - cx) / bh; }
  return { tier: 'outline', rot, box: frac, mask: turned, aspect, profile: { xl, xr, aspect } };
}
