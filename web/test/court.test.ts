// Manual court calibration geometry. All data here is synthetic: a pinhole camera is simulated and the
// landmarks it would show are "marked" with controlled errors. No footage is involved.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { courtPolylines, courtToImage, imageToCourt, LANDMARKS, MarkedPoint, modelFrom, projectRow, solveCalibration } from '../src/shared/court';

const W = 1280, H = 720;

/** A camera behind and above the near baseline, a little off-centre, looking down the court. */
function camera(k1 = 0) {
  const f = 760, cam = [5.8, 24.5, 6.2]; // court x, court y, height (m)
  const pitch = 0.52; // rad below the horizon
  const project = (X: number, Y: number): [number, number] => {
    const dx = X - cam[0], dy = cam[1] - Y, dz = -cam[2]; // forward = toward the far wall
    const zc = dy * Math.cos(pitch) - dz * Math.sin(pitch);
    const yc = -dy * Math.sin(pitch) - dz * Math.cos(pitch);
    let u = (f * dx) / zc, v = (f * yc) / zc;
    if (k1) { // lens distortion: invert the model's undistortion numerically
      const n = Math.max(W, H);
      let xd = u / n, yd = v / n;
      for (let i = 0; i < 30; i++) { const s = 1 + k1 * (xd * xd + yd * yd); xd = u / n / s; yd = v / n / s; }
      u = xd * n; v = yd * n;
    }
    return [W / 2 + u, H / 2 + v];
  };
  return project;
}

function mark(ids: string[], project: (x: number, y: number) => [number, number], noise = 0, seed = 1): MarkedPoint[] {
  let s = seed;
  const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648 - 0.5; };
  return ids.map((id) => {
    const l = LANDMARKS.find((x) => x.id === id)!;
    const [x, y] = project(l.x, l.y);
    return { id, x: x + rnd() * 2 * noise, y: y + rnd() * 2 * noise };
  });
}

const VISIBLE = ['far_l', 'far_r', 'fs_l', 'fs_c', 'fs_r', 'net_c', 'ns_l', 'ns_c', 'ns_r']; // near corners are out of frame

test('a careful marking is accepted, and positions come back in metres', () => {
  const cam = camera();
  const s = solveCalibration(W, H, mark(VISIBLE, cam, 2));
  assert.equal(s.ok, true, JSON.stringify(s.problem));
  assert.equal(s.check!.holdOut.length, VISIBLE.length, 'every landmark was predicted from the others');
  assert.ok(s.check!.maxHoldOutM < 0.6, `hold-out ${s.check!.maxHoldOutM} m`);
  for (const [X, Y] of [[2, 16], [8, 12], [3, 4], [7, 1]]) {
    const [u, v] = cam(X, Y);
    const c = imageToCourt(s.model!, u, v)!;
    assert.ok(Math.hypot(c[0] - X, c[1] - Y) < 0.5, `player at ${X},${Y} measured at ${c}`);
  }
  assert.deepEqual(s.support, [0, 20]);
  assert.ok(courtPolylines(s.model!).length >= 8, 'court lines can be drawn for the preview');
});

test('near corners outside the frame are not needed; the far half alone is not trusted for the whole court', () => {
  const cam = camera();
  const far = solveCalibration(W, H, mark(['far_l', 'far_r', 'fs_l', 'fs_c', 'fs_r', 'net_c'], cam));
  assert.equal(far.ok, true);
  assert.deepEqual(far.support, [0, 13.5], 'positions are trusted only 3.5 m beyond the marked landmarks');
  const row: [number, number, number, number, number, number, number | null, number | null, number] = [1, 0, 0, 0, 0, 0.9, null, null, 0];
  const put = (X: number, Y: number) => { const [u, v] = cam(X, Y); row[1] = u - 20; row[3] = u + 20; row[2] = v - 90; row[4] = v; projectRow(far.model!, far.support!, row); };
  put(4, 12);
  assert.equal(row[8] & 4, 4);
  assert.ok(Math.abs(row[6]! - 4) < 0.1 && Math.abs(row[7]! - 12) < 0.1);
  put(4, 18);
  assert.equal(row[8] & 4, 0, 'a player far outside the marked area gets no court position');
  assert.equal(row[6], null);
});

test('four points fit exactly and prove nothing: a preview is drawn, saving is refused', () => {
  const s = solveCalibration(W, H, mark(['fs_l', 'fs_r', 'ns_l', 'ns_r'], camera()));
  assert.equal(s.ok, false);
  assert.equal(s.problem, 'too_few');
  assert.ok(s.model, 'the projected court can still be previewed');
  assert.equal(s.check!.holdOut.length, 0);
  assert.ok(s.check!.fitPx < 0.01, 'zero residual on the fitted points is not evidence');
});

test('a misplaced landmark is caught by the points that were not used to fit it', () => {
  const pts = mark(VISIBLE, camera(), 1);
  const bad = pts.find((p) => p.id === 'ns_r')!;
  bad.x -= 90; bad.y -= 40;
  const s = solveCalibration(W, H, pts);
  assert.equal(s.ok, false);
  assert.equal(s.problem, 'misaligned');
  assert.equal(s.landmark, 'ns_r');
  // with only five points the same mistake is still refused
  const five = pts.filter((p) => ['fs_l', 'fs_r', 'net_c', 'ns_l', 'ns_r'].includes(p.id));
  assert.equal(solveCalibration(W, H, five).ok, false);
});

test('mirrored, degenerate and narrow markings are rejected', () => {
  const cam = camera();
  const swap: Record<string, string> = { fs_l: 'fs_r', fs_r: 'fs_l', ns_l: 'ns_r', ns_r: 'ns_l', far_l: 'far_r', far_r: 'far_l' };
  const mirrored = mark(VISIBLE, cam).map((p) => ({ ...p, id: swap[p.id] ?? p.id }));
  assert.equal(solveCalibration(W, H, mirrored).problem, 'mirrored');
  assert.equal(solveCalibration(W, H, mark(['ns_l', 'ns_c', 'ns_r', 'fs_c'], cam).map((p, i) => (i === 3 ? { ...p, id: 'net_c' } : p))).ok, false);
  assert.equal(solveCalibration(W, H, mark(['ns_l', 'ns_c', 'ns_r', 'net_c'], cam)).problem, 'collinear');
  assert.equal(solveCalibration(W, H, mark(['far_l', 'far_r', 'fs_l', 'fs_c', 'fs_r'], cam)).problem, 'narrow');
  const dup = mark(['fs_l', 'fs_r', 'ns_l', 'ns_r', 'net_c'], cam);
  assert.equal(solveCalibration(W, H, [...dup, dup[0]]).problem, 'duplicate');
  assert.equal(solveCalibration(W, H, [...dup.slice(0, 4), { ...dup[4], x: dup[0].x + 3, y: dup[0].y }]).problem, 'too_close');
  assert.equal(solveCalibration(W, H, [...dup.slice(0, 4), { ...dup[4], x: W + 50 }]).problem, 'outside_frame');
  assert.equal(solveCalibration(W, H, [...dup.slice(0, 4), { ...dup[4], id: 'nope' }]).problem, 'unknown_landmark');
});

test('a wide-angle lens: with enough landmarks the lens term is estimated and checked by hold-out', () => {
  const cam = camera(-0.18);
  const pts = mark([...VISIBLE, 'net_l', 'net_r'], cam, 1);
  const s = solveCalibration(W, H, pts);
  assert.equal(s.ok, true, `${s.problem} ${JSON.stringify(s.check)}`);
  assert.ok(s.model!.k1 < -0.05, `k1 ${s.model!.k1}`);
  const [u, v] = cam(8.5, 15);
  const c = imageToCourt(s.model!, u, v)!;
  assert.ok(Math.hypot(c[0] - 8.5, c[1] - 15) < 0.5, `measured ${c}`);
  const back = courtToImage(s.model!, c[0], c[1])!;
  assert.ok(Math.hypot(back[0] - u, back[1] - v) < 1, 'court -> image inverts image -> court');
});

test('image points above the horizon have no court position', () => {
  const s = solveCalibration(W, H, mark(VISIBLE, camera()));
  assert.equal(imageToCourt(s.model!, W / 2, -4000), null);
  assert.ok(modelFrom(W, H, 0, s.model!.H));
});
