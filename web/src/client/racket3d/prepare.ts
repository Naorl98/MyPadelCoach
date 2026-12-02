// Browser side of reading the photos: load each one through the listing's ordinary, permission-checked photo URL,
// find the racket in it, and cut the texture the 3D preview uses. The cut-out exists only in memory, only for the
// preview. The photo itself is not touched, re-encoded or uploaded, and no pixel is repaired, filled or invented:
// a texture is the photo's own pixels, turned upright and cropped.
import { findRacket, frameSize, morph, type Found, type Kind } from './segment';
import { presetProfile, resample, THICKNESS, type Angle, type Profile } from './model';
import { fitBar, fitFace, PIVOT, transpose, type BarFit, type FaceFit, type Shape } from './locate';

const WORK = 192;  // the racket is located on a small copy
const TEX = 1024;  // longest side of a texture
const FIT = 256;   // the copy the general outline is slid over (ordinary hand-held photos)
/** The lowest part of the racket is the grip. In a hand-held photo a hand is usually on it, so it gets no photo. */
const GRIP = 0.3;

export interface Prepared {
  profile: Profile;
  /** 'photo': the outline was read from the front photo. 'generic': a general outline for the stated shape. */
  outline: 'photo' | 'generic';
  textures: Partial<Record<Angle, HTMLCanvasElement>>;
  /** Angles whose photo could not be placed on the model. Their original photo is still one tap away. */
  unmapped: Angle[];
  /** The grip was left without a photo (hand-held photos): it is drawn hatched. */
  gripHidden: boolean;
}
export class PreviewUnavailable extends Error { constructor(public reason: string) { super(reason); } }

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, bad) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => ok(img);
    img.onerror = () => bad(new PreviewUnavailable('photo_load_failed'));
    img.src = url; // same origin, sent with the member's session: the server decides, exactly as for the gallery
  });
}

function read(img: HTMLImageElement, kind: Kind, prefer: number) {
  const s = WORK / Math.max(img.naturalWidth, img.naturalHeight);
  const w = Math.max(8, Math.round(img.naturalWidth * s)), h = Math.max(8, Math.round(img.naturalHeight * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new PreviewUnavailable('no_canvas');
  g.drawImage(img, 0, 0, w, h);
  return { found: findRacket(g.getImageData(0, 0, w, h).data, w, h, kind, prefer), w, h, s };
}

/** The photo turned upright and cropped to the racket; everything that is not racket becomes transparent. */
function cut(img: HTMLImageElement, f: Found, w: number, h: number, s: number): HTMLCanvasElement {
  const D = frameSize(w, h);                       // the rotated frame, at working scale
  const bw = (f.box.x1 - f.box.x0) * D / s, bh = (f.box.y1 - f.box.y0) * D / s; // the box in source pixels
  const k = Math.min(1, TEX / Math.max(bw, bh));
  const out = document.createElement('canvas'); out.width = Math.max(2, Math.round(bw * k)); out.height = Math.max(2, Math.round(bh * k));
  const g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.save();
  g.translate((-f.box.x0 * D / s) * k, (-f.box.y0 * D / s) * k);
  g.translate((D / s) * k / 2, (D / s) * k / 2);
  g.rotate(f.rot);
  g.scale(k, k);
  g.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
  g.restore();
  // the cut-out is one working pixel generous, so the racket's own edge (where chips are) is never trimmed away
  const m = morph(f.mask, true);
  const mc = document.createElement('canvas'); mc.width = m.w; mc.height = m.h;
  const mg = mc.getContext('2d')!; const id = mg.createImageData(m.w, m.h);
  for (let i = 0; i < m.d.length; i++) id.data[i * 4 + 3] = m.d[i] ? 255 : 0;
  mg.putImageData(id, 0, 0);
  g.globalCompositeOperation = 'destination-in';
  g.drawImage(mc, f.box.x0 * D, f.box.y0 * D, (f.box.x1 - f.box.x0) * D, (f.box.y1 - f.box.y0) * D, 0, 0, out.width, out.height);
  return out;
}

// ---- ordinary hand-held photos: the general outline is placed on the photo, nothing is cut out --------------------
function small(img: HTMLImageElement) {
  const s = FIT / Math.max(img.naturalWidth, img.naturalHeight);
  const w = Math.max(8, Math.round(img.naturalWidth * s)), h = Math.max(8, Math.round(img.naturalHeight * s));
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true });
  if (!g) throw new PreviewUnavailable('no_canvas');
  g.drawImage(img, 0, 0, w, h);
  return { data: g.getImageData(0, 0, w, h).data, w, h, s };
}
const pause = () => new Promise<void>((ok) => setTimeout(ok, 0)); // let the page breathe between photos

/** The photo turned and cropped so the placed outline fills the picture. Whatever lies beyond the photo's own border stays empty. */
function faceTexture(img: HTMLImageElement, f: FaceFit, s: number): HTMLCanvasElement {
  const H = f.height / s, k = Math.min(1, TEX / H);
  const out = document.createElement('canvas'); out.width = Math.max(2, Math.round(H * f.aspect * k)); out.height = Math.max(2, Math.round(H * k));
  const g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.translate(out.width / 2, out.height * PIVOT); g.rotate(-f.rot); g.scale(k, k);
  g.drawImage(img, -f.cx / s, -(f.top / s + H * PIVOT));
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, Math.round(out.height * (1 - GRIP)), out.width, out.height);
  return out;
}
/** An edge photo cropped to the bar that was found. `across` is the top edge: the bar lies across the photo. */
function barTexture(img: HTMLImageElement, b: BarFit, s: number, across: boolean): HTMLCanvasElement {
  const len = b.length / s, wid = b.width / s, k = Math.min(1, TEX / len);
  const out = document.createElement('canvas');
  out.width = Math.max(2, Math.round((across ? len : wid) * k)); out.height = Math.max(2, Math.round((across ? wid : len) * k));
  const g = out.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.scale(k, k);
  if (across) g.drawImage(img, -b.top / s, -(b.cx - b.width / 2) / s);
  else g.drawImage(img, -(b.cx - b.width / 2) / s, -b.top / s);
  g.setTransform(1, 0, 0, 1, 0, 0);
  if (!across) g.clearRect(0, Math.round(out.height * (1 - GRIP)), out.width, out.height);
  return out;
}
function placed(img: HTMLImageElement, a: Angle, shape: Shape, aspect: number): HTMLCanvasElement | null {
  const p = small(img);
  if (a === 'front' || a === 'back') {
    const f = fitFace(p.data, p.w, p.h, shape);
    // the back must be the same racket seen from behind: about the same proportions as the front
    return 'fail' in f || Math.abs(f.aspect / aspect - 1) > 0.15 ? null : faceTexture(img, f, p.s);
  }
  if (a === 'top') {
    // only a top edge that lies ACROSS the photo can be placed: seen end-on, nothing in the photo says which side is the front
    const b = fitBar(transpose(p.data, p.w, p.h), p.h, p.w, THICKNESS / aspect, true);
    return 'fail' in b ? null : barTexture(img, b, p.s, true);
  }
  const b = fitBar(p.data, p.w, p.h, THICKNESS);
  return 'fail' in b ? null : barTexture(img, b, p.s, false);
}

const KIND: Record<Angle, Kind> = { front: 'face', back: 'face', right: 'side', left: 'side', top: 'top' };

export async function prepare(urls: Record<Angle, string>, shape: 'round' | 'teardrop' | 'diamond' | 'unknown' | null): Promise<Prepared> {
  // the front photo decides whether there is a preview at all
  const frontImg = await load(urls.front);
  const front = read(frontImg, 'face', 0);
  const others = ['back', 'right', 'left', 'top'] as Angle[];
  const unmapped: Angle[] = [];
  if (!('fail' in front.found) && front.found.tier === 'outline' && front.found.profile) {
    // The racket stands clear of a plain background: its own outline is read from the photo and every photo is cut out.
    const f = front.found;
    const profile = resample(f.profile!);
    const textures: Prepared['textures'] = { front: cut(frontImg, f, front.w, front.h, front.s) };
    for (const a of others) {
      try {
        const img = await load(urls[a]);
        const r = read(img, KIND[a], f.rot);
        const ok = !('fail' in r.found) && (a !== 'back' || (r.found.tier === 'outline' && Math.abs(r.found.aspect / f.aspect - 1) <= 0.15));
        if (ok) textures[a] = cut(img, r.found as Found, r.w, r.h, r.s);
        else { await pause(); const t = placed(img, a, shape, f.aspect); if (t) textures[a] = t; else unmapped.push(a); }
      } catch { unmapped.push(a); }
    }
    return { profile, outline: 'photo', textures, unmapped, gripHidden: false };
  }
  // An ordinary hand-held photo (a room behind the racket, a hand on the grip). The general outline for the stated
  // shape is placed where the head is; the front photo decides whether there is a preview at all.
  await pause();
  const p = small(frontImg);
  const f = fitFace(p.data, p.w, p.h, shape);
  if ('fail' in f) throw new PreviewUnavailable('front_not_found');
  const textures: Prepared['textures'] = { front: faceTexture(frontImg, f, p.s) };
  for (const a of others) {
    try {
      await pause();
      const t = placed(await load(urls[a]), a, shape, f.aspect);
      if (t) textures[a] = t; else unmapped.push(a);
    } catch { unmapped.push(a); }
  }
  return { profile: presetProfile(shape, f.aspect), outline: 'generic', textures, unmapped, gripHidden: true };
}
