// The approximate racket: a flat body with the outline of the front photo (or a generic outline for the stated
// shape), and the rule that says which photo covers which part of the surface. Pure, so the orientation rules
// below are checked by tests.
//
// Model space: the racket stands upright, x to the right when you look at the FRONT face, y up (handle at the
// bottom), z toward you. Its height is 1. Every photo is projected straight onto the surfaces that faced its
// camera, and onto nothing else:
//
//   front  camera on +z   picture right = +x   picture up = +y
//   back   camera on -z   picture right = -x   picture up = +y   (walk around the racket: nothing is mirrored)
//   right  camera on +x   picture right = -z   picture up = +y   (the racket's right when the front faces you)
//   left   camera on -x   picture right = +z   picture up = +y
//   top    camera on +y   picture right = +x   picture up = -z   (taken from above with the front face toward you)
//
// A surface that no camera faced (the underside of the head, the end of the handle, the corners between two
// views) gets no photo. It is drawn hatched, never filled in.

export type Angle = 'front' | 'back' | 'right' | 'left' | 'top';
export type Group = Angle | 'none';
export const GROUPS: Group[] = ['front', 'back', 'right', 'left', 'top', 'none'];

/** Thickness over length of a padel racket (38 mm over 455 mm). The same for every listing: it is not measured. */
export const THICKNESS = 0.084;
/** A surface takes a photo only when it faced that camera within 60 degrees. */
const FACING = 0.5;

export interface Profile { xl: Float32Array; xr: Float32Array; aspect: number } // rows from the handle end up; x in units of the height

/** A generic outline for the stated shape, as wide as the photo says the racket is. Clearly approximate. */
export function presetProfile(shape: 'round' | 'teardrop' | 'diamond' | 'unknown' | null, aspect: number, rows = 64): Profile {
  const xl = new Float32Array(rows), xr = new Float32Array(rows);
  const half = aspect / 2, handle = Math.min(0.036, half * 0.3);
  // where the head is widest (from the handle end), and how blunt its top is
  const [c, blunt] = shape === 'round' ? [0.68, 2] : shape === 'diamond' ? [0.79, 2.6] : [0.73, 2.2];
  for (let r = 0; r < rows; r++) {
    const t = r / (rows - 1);
    let hw = handle;
    if (t > 0.27) {
      const up = t >= c ? (t - c) / (1 - c) : 0, down = t < c ? (c - t) / (c - 0.3) : 0;
      const head = t >= c ? Math.pow(Math.max(0, 1 - Math.pow(up, blunt)), 1 / blunt) : Math.pow(Math.max(0, 1 - Math.pow(Math.min(1, down), 1.7)), 1 / 1.7);
      hw = Math.max(handle, half * head);
    }
    xl[r] = -hw; xr[r] = hw;
  }
  return { xl, xr, aspect };
}

/** The outline read from the photo, resampled to a fixed number of rows and lightly evened out (geometry only). */
export function resample(p: Profile, rows = 64): Profile {
  const n = p.xl.length, xl = new Float32Array(rows), xr = new Float32Array(rows);
  const at = (a: Float32Array, f: number) => { const i = Math.min(n - 1, Math.max(0, f)), i0 = Math.floor(i), i1 = Math.min(n - 1, i0 + 1), k = i - i0; return a[i0] * (1 - k) + a[i1] * k; };
  for (let r = 0; r < rows; r++) { const f = (r / (rows - 1)) * (n - 1); xl[r] = at(p.xl, f); xr[r] = at(p.xr, f); }
  const even = (a: Float32Array) => { const o = new Float32Array(rows); for (let r = 0; r < rows; r++) o[r] = (a[Math.max(0, r - 1)] + 2 * a[r] + a[Math.min(rows - 1, r + 1)]) / 4; return o; };
  return { xl: even(xl), xr: even(xr), aspect: p.aspect };
}

/** Where a point of the surface is in the photo of its group: (0,0) is the picture's top left. */
export function uvOf(g: Angle, x: number, y: number, z: number, aspect: number, t = THICKNESS): [number, number] {
  const v = 0.5 - y;
  switch (g) {
    case 'front': return [x / aspect + 0.5, v];
    case 'back': return [0.5 - x / aspect, v];
    case 'right': return [0.5 - z / t, v];
    case 'left': return [0.5 + z / t, v];
    case 'top': return [x / aspect + 0.5, 0.5 + z / t];
  }
}

/** Which photo, if any, covers a piece of the rim whose outward direction is (nx, ny). */
export function rimGroup(nx: number, ny: number): Group {
  if (nx > FACING && nx >= Math.abs(ny)) return 'right';
  if (nx < -FACING && -nx >= Math.abs(ny)) return 'left';
  if (ny > FACING) return 'top';
  return 'none'; // faces downward or sits between two views: nobody photographed it
}

export interface Part { pos: number[]; nrm: number[]; uv: number[] }
export type Mesh = Record<Group, Part>;

export function buildMesh(profile: Profile, t = THICKNESS, cols = 10): Mesh {
  const mesh = Object.fromEntries(GROUPS.map((g) => [g, { pos: [], nrm: [], uv: [] }])) as unknown as Mesh;
  const rows = profile.xl.length, a = profile.aspect, hz = t / 2;
  const y = (r: number) => -0.5 + r / (rows - 1);
  const put = (g: Group, p: [number, number, number], n: [number, number, number]) => {
    const part = mesh[g];
    part.pos.push(...p); part.nrm.push(...n);
    const uv = g === 'none' ? [0, 0] : uvOf(g, p[0], p[1], p[2], a, t);
    part.uv.push(uv[0], uv[1]);
  };
  const quad = (g: Group, n: [number, number, number], p0: [number, number, number], p1: [number, number, number], p2: [number, number, number], p3: [number, number, number]) => {
    for (const p of [p0, p1, p2, p0, p2, p3]) put(g, p, n);
  };
  // the two faces
  for (let r = 0; r < rows - 1; r++) for (let j = 0; j < cols; j++) {
    const x = (rr: number, jj: number) => profile.xl[rr] + ((profile.xr[rr] - profile.xl[rr]) * jj) / cols;
    quad('front', [0, 0, 1], [x(r, j), y(r), hz], [x(r, j + 1), y(r), hz], [x(r + 1, j + 1), y(r + 1), hz], [x(r + 1, j), y(r + 1), hz]);
    quad('back', [0, 0, -1], [x(r, j + 1), y(r), -hz], [x(r, j), y(r), -hz], [x(r + 1, j), y(r + 1), -hz], [x(r + 1, j + 1), y(r + 1), -hz]);
  }
  // the rim: up the right side, across the top, down the left side, across the end of the handle
  const loop: [number, number][] = [];
  for (let r = 0; r < rows; r++) loop.push([profile.xr[r], y(r)]);
  for (let r = rows - 1; r >= 0; r--) loop.push([profile.xl[r], y(r)]);
  for (let i = 0; i < loop.length; i++) {
    const p = loop[i], q = loop[(i + 1) % loop.length];
    const dx = q[0] - p[0], dy = q[1] - p[1], len = Math.hypot(dx, dy);
    if (len < 1e-6) continue;
    const nx = dy / len, ny = -dx / len; // the loop runs counter-clockwise seen from the front, so this points outward
    quad(rimGroup(nx, ny), [nx, ny, 0], [p[0], p[1], hz], [p[0], p[1], -hz], [q[0], q[1], -hz], [q[0], q[1], hz]);
  }
  return mesh;
}

// ---- the view -----------------------------------------------------------------------------------------------
export interface View { yaw: number; pitch: number; zoom: number; panX: number; panY: number }
export const HOME: View = { yaw: 0, pitch: 0, zoom: 1, panX: 0, panY: 0 };
/** The turn that brings each photographed side to face the viewer. */
export const PRESET: Record<Angle, { yaw: number; pitch: number }> = {
  front: { yaw: 0, pitch: 0 },
  back: { yaw: Math.PI, pitch: 0 },
  right: { yaw: -Math.PI / 2, pitch: 0 },
  left: { yaw: Math.PI / 2, pitch: 0 },
  top: { yaw: 0, pitch: Math.PI / 2 },
};
export const MAX_ZOOM = 5;
export const clampView = (v: View): View => {
  const zoom = Math.min(MAX_ZOOM, Math.max(1, v.zoom)), lim = 0.6 * (1 - 1 / zoom) + 0.02 * (zoom > 1 ? 1 : 0);
  return { yaw: v.yaw, pitch: Math.min(Math.PI / 2, Math.max(-Math.PI / 2, v.pitch)), zoom, panX: Math.min(lim, Math.max(-lim, v.panX)), panY: Math.min(lim, Math.max(-lim, v.panY)) };
};
/** Rotation of the model: first about the vertical axis (yaw), then tilted toward the viewer (pitch). Row-major 3x3. */
export function rotation(yaw: number, pitch: number): number[] {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  // Rx(pitch) * Ry(yaw)
  return [cy, 0, sy, sp * sy, cp, -sp * cy, -cp * sy, sp, cp * cy];
}
export const apply = (m: number[], p: [number, number, number]): [number, number, number] => [m[0] * p[0] + m[1] * p[1] + m[2] * p[2], m[3] * p[0] + m[4] * p[1] + m[5] * p[2], m[6] * p[0] + m[7] * p[1] + m[8] * p[2]];
/** Which preset, if any, the view is at (within two degrees). */
export function presetAt(v: View): Angle | null {
  const near = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))) < 0.035;
  for (const k of Object.keys(PRESET) as Angle[]) {
    const p = PRESET[k];
    if (near(v.pitch, p.pitch) && (k === 'top' ? true : near(v.yaw, p.yaw))) return k;
  }
  return null;
}
