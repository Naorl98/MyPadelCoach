// The profile picture is resized on the device before upload: a 512x512 centre crop, JPEG.

const SIZE = 512;

export async function decode(file: Blob): Promise<{ src: CanvasImageSource; w: number; h: number; done: () => void }> {
  if (typeof createImageBitmap === 'function') {
    try {
      const b = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { src: b, w: b.width, h: b.height, done: () => b.close() };
    } catch { /* fall through to <img>, which decodes more formats on some browsers */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    await new Promise<void>((ok, bad) => { img.onload = () => ok(); img.onerror = () => bad(new Error('decode')); img.src = url; });
    return { src: img, w: img.naturalWidth, h: img.naturalHeight, done: () => URL.revokeObjectURL(url) };
  } catch (e) { URL.revokeObjectURL(url); throw e; }
}

/** Throws when the file is not an image the browser can read. */
export async function resizeAvatar(file: Blob): Promise<Blob> {
  const { src, w, h, done } = await decode(file);
  try {
    if (!w || !h) throw new Error('decode');
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    const side = Math.min(w, h); // cover: the largest centred square
    ctx.drawImage(src, (w - side) / 2, (h - side) / 2, side, side, 0, 0, SIZE, SIZE);
    const blob = await new Promise<Blob | null>((ok) => canvas.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob) throw new Error('encode');
    return blob;
  } finally { done(); }
}
