// The 360° preview: which photo lands where, which way round, and when a photo is refused.
// The pictures here are drawn by the test (a racket-like shape on a background). They check geometry and
// orientation rules. They are not photographs and say nothing about how real photos of real rackets behave.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findRacket, objectMask, rotateMask, boxOf, type Found } from '../src/client/racket3d/segment';
import { apply, buildMesh, clampView, PRESET, presetAt, presetProfile, rimGroup, rotation, THICKNESS, uvOf, type Angle } from '../src/client/racket3d/model';

type Px = [number, number, number];
/** A picture w x h: background with mild noise, and a racket (head, throat, handle) centred at (cx, cy), `len` long, turned by `turn` (clockwise). */
function picture(w: number, h: number, o: { cx?: number; cy?: number; len?: number; turn?: number; bg?: Px; body?: Px; mark?: boolean; clutter?: boolean; holes?: boolean; side?: boolean } = {}) {
  const { cx = w / 2, cy = h / 2, len = h * 0.8, turn = 0, bg = [205, 198, 186], body = [28, 34, 48], mark = false, clutter = false, holes = false, side = false } = o;
  const d = new Uint8ClampedArray(w * h * 4);
  let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff - 0.5);
  const cs = Math.cos(-turn), sn = Math.sin(-turn);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    // into the racket's own frame: u across, v along (0 at the top of the head, 1 at the end of the handle)
    const px = x + 0.5 - cx, py = y + 0.5 - cy;
    const u = (cs * px - sn * py) / len, v = (sn * px + cs * py) / len + 0.5;
    let c: Px = [bg[0] + rnd() * 10, bg[1] + rnd() * 10, bg[2] + rnd() * 10];
    if (clutter && ((x > w * 0.7 && y > h * 0.75) || (x < w * 0.25 && y < h * 0.2))) c = [90, 60, 40]; // furniture reaching the picture's edge
    let inside: boolean;
    if (side) inside = v >= 0 && v <= 1 && Math.abs(u) < 0.042;
    else {
      const head = ((u * u) / (0.285 * 0.285) + ((v - 0.31) * (v - 0.31)) / (0.31 * 0.31)) <= 1;
      const throat = v > 0.5 && v <= 0.72 && Math.abs(u) < 0.036 + (0.72 - v) * 0.45;
      const handle = v > 0.7 && v <= 1 && Math.abs(u) < 0.036;
      inside = head || throat || handle;
      if (inside && holes && head && Math.hypot(((u + 2) % 0.07) - 0.035, ((v + 2) % 0.07) - 0.035) < 0.012 && Math.hypot(u, v - 0.31) < 0.2) inside = false; // drilled holes: the background shows through
    }
    if (inside) {
      c = [body[0], body[1], body[2]];
      if (mark && u > 0.1 && u < 0.2 && v > 0.2 && v < 0.3) c = [230, 40, 40]; // a red patch on the racket's own right-hand side, near the top
    }
    const i = (y * w + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = 255;
  }
  return d;
}
const ok = (r: ReturnType<typeof findRacket>): Found => { assert.ok(!('fail' in r), `expected a racket, got ${JSON.stringify(r)}`); return r as Found; };
const deg = (r: number) => Math.round((r * 180) / Math.PI) + 0;

test('3d: an upright racket is found, with its outline, and holes in the face do not break it', () => {
  const f = ok(findRacket(picture(150, 190, { holes: true }), 150, 190, 'face'));
  assert.equal(f.tier, 'outline');
  assert.equal(deg(f.rot), 0, 'already upright: the photo is not turned');
  assert.ok(Math.abs(f.aspect - 0.57 / 1) < 0.06, `width over length ${f.aspect}`);
  const p = f.profile!;
  const rows = p.xl.length, w = (r: number) => p.xr[r] - p.xl[r];
  assert.ok(w(Math.floor(rows * 0.05)) < 0.12 && w(Math.floor(rows * 0.7)) > 0.5, 'handle rows come first (narrow), head rows last (wide)');
  assert.ok(Math.abs(p.xl[Math.floor(rows * 0.7)] + p.xr[Math.floor(rows * 0.7)]) < 0.03, 'centred');
});

test('3d: photos taken sideways, upside down or tilted are stood upright by a turn, never mirrored', () => {
  for (const turn of [Math.PI / 2, -Math.PI / 2, Math.PI, 0.3, -0.5]) {
    const big = picture(200, 200, { turn, len: 150, mark: true });
    const f = ok(findRacket(big, 200, 200, 'face'));
    // the turn found undoes the turn drawn
    const total = Math.atan2(Math.sin(f.rot + turn), Math.cos(f.rot + turn));
    assert.ok(Math.abs(total) < 0.06, `drawn ${deg(turn)}°, corrected by ${deg(f.rot)}°`);
    // and the red patch, which sits on the racket's right near the top, is on the right near the top afterwards.
    // (A mirror image would put it on the left.) Checked by turning the red pixels with the same rule the texture uses.
    const red = { w: 200, h: 200, d: new Uint8Array(200 * 200) };
    for (let i = 0; i < 200 * 200; i++) if (big[i * 4] > 200 && big[i * 4 + 1] < 80) red.d[i] = 1;
    const rb = boxOf(rotateMask(red, f.rot))!, D = f.mask.w;
    const u = ((rb.x0 + rb.x1) / 2 / D - f.box.x0) / (f.box.x1 - f.box.x0), v = ((rb.y0 + rb.y1) / 2 / D - f.box.y0) / (f.box.y1 - f.box.y0);
    assert.ok(u > 0.7 && v < 0.4, `patch at u=${u.toFixed(2)}, v=${v.toFixed(2)} for a ${deg(turn)}° photo`);
  }
});

test('3d: an off-centre racket is cropped to itself; a racket that leaves the picture or sits in clutter is refused', () => {
  const f = ok(findRacket(picture(220, 200, { cx: 150, cy: 105, len: 150 }), 220, 200, 'face'));
  const D = f.mask.w, cx = ((f.box.x0 + f.box.x1) / 2) * D - (D - 220) / 2;
  assert.ok(Math.abs(cx - 150) < 3, `box centre ${cx}`);
  assert.ok('fail' in findRacket(picture(150, 190, { cy: 150 }), 150, 190, 'face'), 'a racket that leaves the picture is refused');
  assert.equal(ok(findRacket(picture(150, 190, { clutter: true }), 150, 190, 'face')).tier, 'outline', 'other things at the edges of the picture do not become part of the racket');
  assert.ok('fail' in findRacket(picture(150, 190, { body: [200, 195, 184] }), 150, 190, 'face'), 'a racket the colour of the floor is not guessed at');
  assert.ok('fail' in findRacket(picture(150, 190, { len: 30 }), 150, 190, 'face'), 'too small to map');
});

test('3d: edge photos are accepted only edge-on; a face photo in an edge slot is refused', () => {
  const side = ok(findRacket(picture(120, 200, { side: true, len: 170 }), 120, 200, 'side'));
  assert.equal(side.tier, 'box');
  assert.ok(side.aspect > 1 / 20 && side.aspect < 1 / 5);
  assert.deepEqual(findRacket(picture(150, 190), 150, 190, 'side'), { fail: 'wrong_proportions' });
  // the handle end cannot be told from the side: the photo is taken to be the same way up as the front one
  assert.equal(deg(ok(findRacket(picture(120, 200, { side: true, len: 170 }), 120, 200, 'side', Math.PI)).rot), 180);
  // the top edge lies flat, turned as little as possible
  const top = ok(findRacket(picture(200, 120, { side: true, len: 110, turn: Math.PI / 2 }), 200, 120, 'top'));
  assert.equal(deg(top.rot), 0);
  assert.ok(top.aspect > 3);
  assert.equal(Math.abs(deg(ok(findRacket(picture(140, 200, { side: true, len: 110 }), 140, 200, 'top')).rot)), 90, 'a top photo held the other way is laid flat');
});

test('3d: each photo is placed the way its camera saw the racket', () => {
  const a = 0.57, t = THICKNESS;
  // front: the racket's right (+x) is the right of the picture, the top of the head is the top of the picture
  assert.deepEqual(uvOf('front', a / 2, 0.5, 0, a).map((v) => +v.toFixed(3)), [1, 0]);
  assert.deepEqual(uvOf('front', -a / 2, -0.5, 0, a).map((v) => +v.toFixed(3)), [0, 1]);
  // back: seen from behind, the racket's right is on the LEFT of the picture. Text on the back reads normally.
  assert.equal(+uvOf('back', a / 2, 0, 0, a)[0].toFixed(3), 0);
  assert.equal(+uvOf('back', -a / 2, 0, 0, a)[0].toFixed(3), 1);
  // right edge: the front face (+z) is on the left of the picture; left edge: on the right
  assert.equal(+uvOf('right', 0, 0, t / 2, a)[0].toFixed(3), 0);
  assert.equal(+uvOf('left', 0, 0, t / 2, a)[0].toFixed(3), 1);
  // top edge, taken from above with the front toward the photographer: front at the bottom of the picture
  assert.deepEqual(uvOf('top', a / 2, 0.5, t / 2, a).map((v) => +v.toFixed(3)), [1, 1]);

  // the same statements through the view: turn the model to a preset, and what faces the viewer is that photo's surface,
  // with the picture's right on the viewer's right and the picture's top at the top
  const probe: Record<Angle, { centre: [number, number, number]; right: [number, number, number]; up: [number, number, number] }> = {
    front: { centre: [0, 0, t / 2], right: [0.1, 0, t / 2], up: [0, 0.1, t / 2] },
    back: { centre: [0, 0, -t / 2], right: [-0.1, 0, -t / 2], up: [0, 0.1, -t / 2] },
    right: { centre: [a / 2, 0, 0], right: [a / 2, 0, -0.01], up: [a / 2, 0.1, 0] },
    left: { centre: [-a / 2, 0, 0], right: [-a / 2, 0, 0.01], up: [-a / 2, 0.1, 0] },
    top: { centre: [0, 0.5, 0], right: [0.1, 0.5, 0], up: [0, 0.5, -0.01] },
  };
  for (const k of Object.keys(probe) as Angle[]) {
    const m = rotation(PRESET[k].yaw, PRESET[k].pitch), p = probe[k];
    const c = apply(m, p.centre), r = apply(m, p.right), u = apply(m, p.up);
    assert.ok(c[2] > 0.03, `${k}: its surface faces the viewer`);
    assert.ok(r[0] > c[0] + 0.005 && Math.abs(r[1] - c[1]) < 1e-6, `${k}: picture right is screen right`);
    assert.ok(u[1] > c[1] + 0.005 && Math.abs(u[0] - c[0]) < 1e-6, `${k}: picture up is screen up`);
    // and the texture coordinate grows to the right and downward on screen, as in the picture
    const uv = (q: [number, number, number]) => uvOf(k, q[0], q[1], q[2], a);
    assert.ok(uv(p.right)[0] > uv(p.centre)[0], `${k}: u grows to the right`);
    assert.ok(uv(p.up)[1] < uv(p.centre)[1], `${k}: v grows downward`);
    assert.equal(presetAt({ ...PRESET[k], zoom: 1, panX: 0, panY: 0 }), k);
  }
});

test('3d: surfaces nobody photographed get no photo', () => {
  assert.equal(rimGroup(1, 0), 'right');
  assert.equal(rimGroup(-1, 0), 'left');
  assert.equal(rimGroup(0, 1), 'top');
  assert.equal(rimGroup(0, -1), 'none', 'the end of the handle and the underside of the head');
  assert.equal(rimGroup(0.45, -0.89), 'none', 'the shoulders, which face downward');
  assert.equal(rimGroup(0.62, 0.78), 'top');
  assert.equal(rimGroup(0.78, 0.62), 'right');
  for (const shape of ['round', 'teardrop', 'diamond', 'unknown', null] as const) {
    const mesh = buildMesh(presetProfile(shape, 0.57));
    for (const g of ['front', 'back', 'right', 'left', 'top', 'none'] as const) assert.ok(mesh[g].pos.length > 0, `${shape}: ${g} has surface`);
    for (const g of ['front', 'back', 'right', 'left', 'top'] as const) {
      const uv = mesh[g].uv; let lo = Infinity, hi = -Infinity;
      for (const v of uv) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      assert.ok(lo > -0.01 && hi < 1.01, `${shape}: ${g} stays inside its photo (${lo.toFixed(2)}..${hi.toFixed(2)})`);
      assert.ok(mesh[g].pos.every((v) => Number.isFinite(v)));
    }
    // every piece of rim that got a side photo really faces that side
    const nr = mesh.right.nrm; for (let i = 0; i < nr.length; i += 3) assert.ok(nr[i] > 0.5);
    const nn = mesh.none.nrm; let down = 0; for (let i = 0; i < nn.length; i += 3) if (nn[i + 1] < -0.5) down++;
    assert.ok(down > 0, 'downward-facing rim is among the unphotographed');
  }
});

test('3d: the view can go all the way round, tilts to straight above and below, and zoom is bounded', () => {
  assert.equal(clampView({ yaw: 40, pitch: 0, zoom: 1, panX: 0, panY: 0 }).yaw, 40, 'no limit on turning');
  assert.equal(clampView({ yaw: 0, pitch: 9, zoom: 1, panX: 0, panY: 0 }).pitch, Math.PI / 2);
  assert.equal(clampView({ yaw: 0, pitch: 0, zoom: 99, panX: 0, panY: 0 }).zoom, 5);
  assert.equal(clampView({ yaw: 0, pitch: 0, zoom: 0.2, panX: 3, panY: 3 }).panX, 0, 'not zoomed: not moved off centre');
  assert.equal(presetAt({ yaw: 0.5, pitch: 0.2, zoom: 1, panX: 0, panY: 0 }), null);
  const { mask, area } = objectMask(picture(60, 80), 60, 80);
  assert.ok(area > 0.1 && mask.d.length === 4800);
});
