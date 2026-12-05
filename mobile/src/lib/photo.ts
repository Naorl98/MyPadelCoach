// Photos on their way to the server. A picture from the camera or the library (HEIC included) is redrawn by
// the system at no more than 1600px on its longest side and saved as JPEG, the same limits as the website, and
// then sent as the body of a PUT with the member's session.
import { Platform } from 'react-native';
import { File, Directory, Paths, UploadType } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { ApiError, client } from './app';

export const PHOTO_MAX = 3 * 1024 * 1024;
const web = Platform.OS === 'web';

export interface Picked { uri: string; width: number; height: number }

/** Opens the camera or the photo library for one still picture. null: the member backed out. Throws Error('permission') when access was refused. */
export async function pickPhoto(from: 'camera' | 'library'): Promise<Picked | null> {
  if (from === 'camera') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new Error('permission');
  }
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsMultipleSelection: false, quality: 1, exif: false };
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  return { uri: a.uri, width: a.width, height: a.height };
}

async function render(p: Picked, longest: number, compress: number, square: boolean): Promise<Picked> {
  let ctx = ImageManipulator.manipulate(p.uri);
  let w = p.width, h = p.height;
  if (square && w && h && w !== h) {
    const side = Math.min(w, h);
    ctx = ctx.crop({ originX: Math.round((w - side) / 2), originY: Math.round((h - side) / 2), width: side, height: side });
    w = h = side;
  }
  if (!w || !h || Math.max(w, h) > longest) ctx = ctx.resize(w >= h ? { width: longest } : { height: longest });
  const ref = await ctx.renderAsync();
  const out = await ref.saveAsync({ format: SaveFormat.JPEG, compress });
  return { uri: out.uri, width: out.width, height: out.height };
}

const sizeOf = async (uri: string): Promise<number> => (web ? (await (await fetch(uri)).blob()).size : new File(uri).size ?? 0);

/** JPEG, longest side `longest`, under 3 MB. Throws Error('unreadable') or Error('photo_too_large'). */
export async function toJpeg(p: Picked, longest = 1600, square = false): Promise<Picked> {
  let out: Picked;
  try {
    out = await render(p, longest, 0.85, square);
    if ((await sizeOf(out.uri)) > PHOTO_MAX) out = await render(p, longest, 0.6, square);
  } catch { throw new Error('unreadable'); }
  if ((await sizeOf(out.uri)) > PHOTO_MAX) throw new Error('photo_too_large');
  return out;
}

/** PUT a prepared JPEG. `onProgress` gets 0..1. Resolves with the server's JSON; rejects with ApiError like every other request. */
export async function putJpeg<T>(path: string, uri: string, onProgress?: (f: number) => void): Promise<T> {
  if (web) return client.request<T>('PUT', path, undefined, await (await fetch(uri)).blob());
  await client.ready();
  let r: { status: number; body: string };
  try {
    r = await new File(uri).upload(client.url(path), {
      httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, sessionType: 'foreground',
      headers: { ...client.authHeaders(), 'content-type': 'image/jpeg' },
      onProgress: onProgress ? (e) => onProgress(Number(e.totalBytes) > 0 ? Number(e.bytesSent) / Number(e.totalBytes) : 0) : undefined,
    });
  } catch { throw new ApiError(0, 'network'); }
  let data: { error?: string; message?: string } = {};
  try { data = JSON.parse(r.body); } catch { /* not JSON */ }
  if (r.status < 200 || r.status >= 300) throw new ApiError(r.status, data.error ?? 'error', data.message, data);
  return data as T;
}

/** A protected picture as a data: URL (for the 360° page, which has no session of its own). */
export async function dataUrl(path: string): Promise<string> {
  if (web) {
    const blob = await (await client.send('GET', path, {})).blob();
    return new Promise((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = () => bad(new Error('read')); fr.readAsDataURL(blob); });
  }
  await client.ready();
  const dir = new Directory(Paths.cache, 'viewer');
  dir.create({ idempotent: true, intermediates: true });
  const dest = new File(dir, `${Date.now()}-${Math.random().toString(36).slice(2)}.jpg`);
  const f = await File.downloadFileAsync(client.url(path), dest, { headers: client.authHeaders(), idempotent: true });
  try { return `data:image/jpeg;base64,${await f.base64()}`; } finally { try { f.delete(); } catch { /* already gone */ } }
}
