// A listing photo is downscaled on the device before upload: longest side 1600px, JPEG, orientation applied.
import { decode } from './avatar';

const LONGEST = 1600;
export const PHOTO_MAX = 3 * 1024 * 1024;

/** Throws Error('unreadable') when the browser cannot decode the file, Error('photo_too_large') when it stays over the limit. */
export async function downscalePhoto(file: Blob): Promise<Blob> {
  let d: Awaited<ReturnType<typeof decode>>;
  try { d = await decode(file); } catch { throw new Error('unreadable'); }
  try {
    if (!d.w || !d.h) throw new Error('unreadable');
    const k = Math.min(1, LONGEST / Math.max(d.w, d.h));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(d.w * k));
    canvas.height = Math.max(1, Math.round(d.h * k));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('unreadable');
    ctx.fillStyle = '#fff'; // a transparent PNG becomes a white background, not black
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(d.src, 0, 0, canvas.width, canvas.height);
    const encode = (q: number) => new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', q));
    let blob = await encode(0.85);
    if (blob && blob.size > PHOTO_MAX) blob = await encode(0.6);
    if (!blob) throw new Error('unreadable');
    if (blob.size > PHOTO_MAX) throw new Error('photo_too_large');
    return blob;
  } finally { d.done(); }
}
