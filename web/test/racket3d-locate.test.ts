// The 360° preview on ordinary hand-held photos: a room behind the racket, a hand on the grip, the racket filling
// the picture. The general outline is placed on the head; nothing is cut out.
// The pictures here are drawn by the test. They check the placing rules. They are not photographs and say nothing
// about how real photos of real rackets behave.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fitBar, fitFace, headContour, transpose, type BarFit, type FaceFit } from '../src/client/racket3d/locate';
import { presetProfile } from '../src/client/racket3d/model';

const W = 144, H = 256;
type Px = [number, number, number];
/** A busy room: floor tiles, a dark chair, hanging cloth, a box. Nothing in it is the same on both sides of any line. */
function room(w = W, h = H) {
  const d = new Uint8ClampedArray(w * h * 4);
  let seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c: Px = [176, 170, 160];
    if ((x + 13) % 47 < 2 || (y + 5) % 41 < 2) c = [150, 145, 136];                         // tile joints
    if (Math.hypot(x - 12, y - 70) < 34 && Math.hypot(x - 12, y - 70) > 24) c = [40, 40, 44]; // a chair's wheel base
    if (x > 30 && x < 75 && y < 34 + ((x * 7) % 9)) c = [70, 96, 140];                        // cloth
    if (x > 78 && y < 26) c = [128, 128, 132];                                                // more cloth
    if (x > 108 && y > 50 && y < 84 && x < 140) c = [228, 228, 224];                          // a box
    if (x < 26 && y > 190) c = [118, 82, 52];                                                 // furniture
    const i = (y * w + x) * 4; d[i] = c[0] + rnd() * 8; d[i + 1] = c[1] + rnd() * 8; d[i + 2] = c[2] + rnd() * 8; d[i + 3] = 255;
  }
  return d;
}
const put = (d: Uint8ClampedArray, w: number, x: number, y: number, c: Px) => { const i = (y * w + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; };
/** A racket face drawn on the room: dark rim, light face with artwork that is the same on both sides, a hand over the grip. */
function face(o: { cx: number; top: number; width: number; aspect?: number; hand?: boolean }) {
  const { cx, top, width, aspect = 0.57, hand = true } = o;
  const d = room(), len = width / aspect, p = presetProfile('teardrop', aspect, 400);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const t = 1 - (y - top) / len; // 1 at the top of the head, 0 at the end of the handle
    if (t < 0 || t > 1) continue;
    const half = p.xr[Math.round(t * 399)] * len, u = Math.abs(x + 0.5 - cx);
    if (u > half) continue;
    let c: Px = u > half - 2.5 || t > 0.985 ? [24, 26, 32] : [168, 180, 198];
    if (t > 0.5 && u < half - 6 && Math.abs(Math.abs((t - 0.72) * len) - u * 0.8) < 5) c = [30, 30, 36]; // an X across the face
    if (t < 0.3) c = [236, 236, 232];                                                                    // white grip
    put(d, W, x, y, c);
  }
  if (hand) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot((x - cx - 6) / 30, (y - (top + len * 0.9)) / 34) < 1) put(d, W, x, y, [196, 150, 120]);
  return d;
}
/** The racket's edge drawn on the room: a dark upright bar with a light pinstripe inside each side, a hand over its lower part. */
function edge(o: { cx: number; top: number; width: number; length: number; hand?: boolean }) {
  const d = room();
  for (let y = o.top; y < Math.min(H, o.top + o.length); y++) for (let x = Math.round(o.cx - o.width / 2); x < Math.round(o.cx + o.width / 2); x++) {
    const e = Math.min(x - Math.round(o.cx - o.width / 2), Math.round(o.cx + o.width / 2) - 1 - x);
    put(d, W, x, y, e === 3 ? [235, 235, 235] : [22, 22, 26]);
  }
  if (o.hand !== false) for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (Math.hypot((x - o.cx) / 26, (y - (o.top + o.length * 0.85)) / 30) < 1) put(d, W, x, y, [196, 150, 120]);
  return d;
}
const got = <T extends FaceFit | BarFit>(r: T | { fail: string }): T => { assert.ok(!('fail' in r), `expected to find it, got ${JSON.stringify(r)}`); return r as T; };
const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

test('3d hand-held: the outline points lie on the head only, evenly, and point outward', () => {
  const pts = headContour('teardrop', 0.57, 80);
  assert.equal(pts.length, 80);
  for (const p of pts) {
    assert.ok(p.y >= 0.43 && p.y <= 1.001, 'no point on the grip or the throat');
    assert.ok(p.nx * p.x >= -1e-6, 'left points face left, right points face right');
    near(Math.hypot(p.nx, p.ny), 1, 1e-6, 'unit direction');
  }
  assert.ok(pts.some((p) => p.ny > 0.9), 'the top of the head is covered');
});

test('3d hand-held: a racket in a busy room with a hand on the grip is placed where its head is', () => {
  for (const o of [{ cx: 74, top: 36, width: 126 }, { cx: 68, top: 18, width: 122 }, { cx: 80, top: 50, width: 100 }]) {
    const f = got<FaceFit>(fitFace(face(o), W, H, 'teardrop'));
    near(f.cx, o.cx, 3, 'axis');
    near(f.top, o.top, 4, 'top');
    near(f.height * f.aspect, o.width, 7, 'width');
    near(f.rot, 0, 0.06, 'upright');
  }
});

test('3d hand-held: the grip running out of the bottom of the picture does not prevent placing', () => {
  const o = { cx: 72, top: 60, width: 132 }; // 232 long from y = 60: the handle ends below the picture
  const f = got<FaceFit>(fitFace(face(o), W, H, 'teardrop'));
  near(f.top, o.top, 4, 'top');
  assert.ok(f.top + f.height > H, 'the racket is reported at its full length, beyond the picture');
});

test('3d hand-held: no racket, or the wrong photo, is refused rather than placed somewhere', () => {
  assert.ok('fail' in fitFace(room(), W, H, 'teardrop'), 'an empty room');
  assert.ok('fail' in fitFace(edge({ cx: 70, top: 30, width: 20, length: 238 }), W, H, 'teardrop'), 'an edge photo is not a face');
  assert.ok('fail' in fitFace(face({ cx: 20, top: 40, width: 126 }), W, H, 'teardrop'), 'a head cut in half by the picture border');
  assert.ok('fail' in fitBar(room(), W, H), 'an empty room has no edge');
  assert.ok('fail' in fitBar(face({ cx: 74, top: 36, width: 126 }), W, H), 'a face photo is not an edge');
});

test('3d hand-held: the edge is found at its full thickness, not at its pinstripes, with a hand below', () => {
  for (const o of [{ cx: 68, top: 28, width: 20 }, { cx: 78, top: 48, width: 18 }]) {
    const b = got<BarFit>(fitBar(edge({ ...o, length: Math.round(o.width / 0.084) }), W, H));
    near(b.cx, o.cx, 2, 'middle');
    near(b.width, o.width, 2, 'thickness');
    near(b.top, o.top, 3, 'top');
    near(b.length, o.width / 0.084, 30, 'length follows from the thickness');
  }
});

test('3d hand-held: a top edge lying across the photo is found; one seen end-on (upright) is left out', () => {
  // across: draw it upright, then swap rows and columns, which is what the viewer does the other way round
  const across = transpose(edge({ cx: 70, top: 60, width: 22, length: 150, hand: false }), W, H); // now H wide, W high
  const b = got<BarFit>(fitBar(transpose(across, H, W), W, H, 22 / 150, true));
  near(b.cx, 70, 2, 'middle'); near(b.top, 60, 3, 'start'); near(b.length, 150, 14, 'length');
  // end-on: the bar stands upright in the photo, so looked for across the photo it is not there
  const upright = edge({ cx: 70, top: 60, width: 22, length: 150, hand: false });
  assert.ok('fail' in fitBar(transpose(upright, W, H), H, W, 22 / 150, true));
});
