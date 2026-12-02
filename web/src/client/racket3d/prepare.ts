// Browser side of reading the photos: load each one through the listing's ordinary, permission-checked photo URL,
// find the racket in it, and cut the texture the 3D preview uses. The cut-out exists only in memory, only for the
// preview. The photo itself is not touched, re-encoded or uploaded, and no pixel is repaired, filled or invented:
// a texture is the photo's own pixels, turned upright and cropped.
import { findRacket, frameSize, morph, type Found, type Kind } from './segment';
import { presetProfile, resample, type Angle, type Profile } from './model';

const WORK = 192;  // the racket is located on a small copy
const TEX = 1024;  // longest side of a texture

export interface Prepared {
  profile: Profile;
  /** 'photo': the outline was read from the front photo. 'generic': a general outline for the stated shape. */
  outline: 'photo' | 'generic';
  textures: Partial<Record<Angle, HTMLCanvasElement>>;
  /** Angles whose photo could not be placed on the model. Their original photo is still one tap away. */
  unmapped: Angle[];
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

const KIND: Record<Angle, Kind> = { front: 'face', back: 'face', right: 'side', left: 'side', top: 'top' };

export async function prepare(urls: Record<Angle, string>, shape: 'round' | 'teardrop' | 'diamond' | 'unknown' | null): Promise<Prepared> {
  // the front photo decides whether there is a preview at all
  const frontImg = await load(urls.front);
  const front = read(frontImg, 'face', 0);
  if ('fail' in front.found) throw new PreviewUnavailable(`front_${front.found.fail}`);
  const f = front.found;
  const profile = f.tier === 'outline' && f.profile ? resample(f.profile) : presetProfile(shape, f.aspect);
  const textures: Prepared['textures'] = { front: cut(frontImg, f, front.w, front.h, front.s) };
  const unmapped: Angle[] = [];
  await Promise.all((['back', 'right', 'left', 'top'] as Angle[]).map(async (a) => {
    try {
      const img = await load(urls[a]);
      const r = read(img, KIND[a], f.rot);
      if ('fail' in r.found) { unmapped.push(a); return; }
      // the back must be the same racket seen from behind: about the same proportions as the front
      if (a === 'back' && Math.abs(r.found.aspect / f.aspect - 1) > 0.15) { unmapped.push(a); return; }
      textures[a] = cut(img, r.found, r.w, r.h, r.s);
    } catch { unmapped.push(a); }
  }));
  return { profile, outline: f.tier === 'outline' ? 'photo' : 'generic', textures, unmapped: (['back', 'right', 'left', 'top'] as Angle[]).filter((a) => unmapped.includes(a)) };
}
