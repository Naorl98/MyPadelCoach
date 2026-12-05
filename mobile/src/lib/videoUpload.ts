// A match video on its way to the server: the same resumable multipart protocol as the website
// (web/src/client/uploader.ts). The server names the part size; parts are PUT one at a time with retries and are
// recorded server-side, so an interrupted upload continues when the same file is chosen again.
// On the phone a part is read from the picked file by byte range, written to a scratch file and sent by the
// system uploader (real byte progress, cancellable). In the browser preview the picked File is sliced.
import { Platform } from 'react-native';
import { Directory, File, Paths, UploadType } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import type { Mode } from '../../../web/src/client/api';
import { ApiError, api, client, kv } from './app';

const web = Platform.OS === 'web';
const KEY = 'vibora.uploads';
export const MAX_BYTES = 8 * 1024 ** 3;

export interface PickedVideo { uri: string; name: string; size: number; type: string; duration: number | null; blob?: Blob }
export type FileProblem = 'type' | 'size' | 'empty';
export class Cancelled extends Error { constructor() { super('cancelled'); } }

/** Opens the library or the camera for one video. null: the member backed out. Throws Error('permission') when the camera was refused. */
export async function pickVideo(from: 'camera' | 'library'): Promise<PickedVideo | null> {
  if (from === 'camera') {
    const p = await ImagePicker.requestCameraPermissionsAsync();
    if (!p.granted) throw new Error('permission');
  }
  // the original file is wanted, not a re-encoded copy: no editing, passthrough export on iOS
  const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], allowsMultipleSelection: false, allowsEditing: false, quality: 1, videoExportPreset: ImagePicker.VideoExportPreset.Passthrough };
  const r = from === 'camera' ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
  if (r.canceled || !r.assets?.[0]) return null;
  const a = r.assets[0];
  const blob = web ? (a.file as Blob | undefined) : undefined;
  const fromUri = decodeURIComponent(a.uri.split(/[?#]/)[0].split('/').pop() ?? '');
  const name = a.fileName || (blob as { name?: string } | undefined)?.name || (/\.\w{2,4}$/.test(fromUri) ? fromUri : 'video.mp4');
  let size = blob?.size ?? a.fileSize ?? 0;
  if (!size && !web) { try { size = new File(a.uri).size ?? 0; } catch { size = 0; } }
  return { uri: a.uri, name, size, type: blob?.type || a.mimeType || '', duration: a.duration ? a.duration / 1000 : null, blob };
}

export function validateVideo(v: PickedVideo, maxBytes = MAX_BYTES): FileProblem | null {
  const ext = v.name.toLowerCase().split('.').pop() ?? '';
  if (!['mp4', 'mov', 'm4v'].includes(ext) && !['video/mp4', 'video/quicktime', 'video/x-m4v'].includes(v.type)) return 'type';
  if (v.size === 0) return 'empty';
  if (v.size > maxBytes) return 'size';
  return null;
}

// ---- unfinished uploads remembered on this device (a handful: the store is small) ----
type Pending = Record<string, { videoId: string; at: number }>;
// the library hands out a new temporary name on every pick, so the file is recognised by its length and duration
const fingerprint = (v: PickedVideo) => `${v.size}:${v.duration === null ? v.name : Math.round(v.duration * 10)}`;
async function loadPending(): Promise<Pending> { try { return JSON.parse((await kv.get(KEY)) || '{}') as Pending; } catch { return {}; } }
async function savePending(p: Pending) {
  const keep = Object.entries(p).sort((a, b) => b[1].at - a[1].at).slice(0, 6);
  await kv.set(KEY, keep.length ? JSON.stringify(Object.fromEntries(keep)) : null);
}
async function forget(v: PickedVideo) { const p = await loadPending(); delete p[fingerprint(v)]; await savePending(p); }
/** Video id of an unfinished upload of this file, if this device remembers one. */
export async function pendingUploadFor(v: PickedVideo): Promise<string | null> { return (await loadPending())[fingerprint(v)]?.videoId ?? null; }

// ---- one part ----
export interface Canceller { cancelled: boolean; abort: (() => void) | null }
export const canceller = (): Canceller => ({ cancelled: false, abort: null });
export function cancel(c: Canceller) { c.cancelled = true; try { c.abort?.(); } catch { /* nothing in flight */ } }

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function putBlob(path: string, blob: Blob, onBytes: (n: number) => void, c: Canceller): Promise<void> {
  // browser preview: XMLHttpRequest reports bytes as they leave; the cookie of the page carries the session
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', client.url(path));
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status, 'part_failed')));
    xhr.onerror = () => reject(new ApiError(0, 'network'));
    xhr.onabort = () => reject(new Cancelled());
    c.abort = () => xhr.abort();
    xhr.send(blob);
  });
}

async function putRange(path: string, source: File, start: number, length: number, onBytes: (n: number) => void, c: Canceller): Promise<void> {
  const dir = new Directory(Paths.cache, 'upload');
  dir.create({ idempotent: true, intermediates: true });
  const part = new File(dir, `part-${Date.now()}.bin`);
  try {
    const handle = source.open();
    let bytes: Uint8Array;
    try { handle.offset = start; bytes = await handle.readBytes(length); } finally { handle.close(); }
    if (bytes.byteLength !== length) throw new ApiError(0, 'unreadable');
    part.create({ overwrite: true });
    await part.write(bytes);
    if (c.cancelled) throw new Cancelled();
    await client.ready();
    const task = part.createUploadTask(client.url(path), {
      httpMethod: 'PUT', uploadType: UploadType.BINARY_CONTENT, sessionType: 'foreground',
      headers: { ...client.authHeaders(), 'content-type': 'application/octet-stream' },
      onProgress: (e) => onBytes(Math.min(length, Number(e.bytesSent))), // the native side reports a BigInt on iOS
    });
    c.abort = () => task.cancel();
    let r: { status: number };
    try { r = await task.uploadAsync(); } catch (e) { if (c.cancelled) throw new Cancelled(); throw e instanceof ApiError ? e : new ApiError(0, 'network'); }
    if (r.status < 200 || r.status >= 300) throw new ApiError(r.status, 'part_failed');
  } finally {
    c.abort = null;
    try { if (part.exists) part.delete(); } catch { /* the cache is cleared by the system anyway */ }
  }
}

/** Sends parts `1..total` of the file to `${base}/parts/<n>`, skipping `done`. Transient failures are retried up to five times each. */
export async function putParts(v: PickedVideo, base: string, partSize: number, done: Set<number>, onSent: (bytes: number) => void, c: Canceller): Promise<void> {
  const total = Math.ceil(v.size / partSize);
  const sizeOf = (n: number) => (n < total ? partSize : v.size - partSize * (total - 1));
  let sent = [...done].reduce((s, n) => s + sizeOf(n), 0);
  onSent(sent);
  const source = v.blob ? null : new File(v.uri);
  for (let n = 1; n <= total; n++) {
    if (done.has(n)) continue;
    const start = (n - 1) * partSize, length = sizeOf(n);
    for (let attempt = 1; ; attempt++) {
      if (c.cancelled) throw new Cancelled();
      try {
        const onBytes = (b: number) => onSent(sent + b);
        if (v.blob) await putBlob(`${base}/parts/${n}`, v.blob.slice(start, start + length), onBytes, c);
        else await putRange(`${base}/parts/${n}`, source as File, start, length, onBytes, c);
        break;
      } catch (e) {
        if (e instanceof Cancelled || c.cancelled) throw new Cancelled();
        const status = e instanceof ApiError ? e.status : 0;
        const unreadable = e instanceof ApiError && e.code === 'unreadable';
        if (unreadable || !(status === 0 || status >= 500 || status === 429) || attempt >= 5) throw e;
        await sleep(1000 * 2 ** (attempt - 1));
      }
    }
    sent += length;
    onSent(sent);
  }
}

export interface UploadProgress { sentBytes: number; totalBytes: number; resumed: boolean }
export interface UploadOptions { mode: Mode; focus: string[]; level: string; onProgress: (p: UploadProgress) => void; cancel: Canceller }

/** Uploads (or continues uploading) a match video for analysis. Resolves with the video id. Rejects with Cancelled or ApiError. */
export async function uploadVideo(v: PickedVideo, o: UploadOptions): Promise<string> {
  const fp = fingerprint(v);
  const pending = await loadPending();
  let videoId: string | null = pending[fp]?.videoId ?? null;
  let partSize = 0;
  let done = new Set<number>();
  let resumed = false;
  if (videoId) {
    try {
      const st = await api.uploadState(videoId);
      if (st.status === 'uploading' && st.size === v.size) { partSize = st.partSize; done = new Set(st.uploadedParts); resumed = done.size > 0; }
      else if (st.status !== 'uploading') { await forget(v); return videoId; } // completed earlier
      else videoId = null;
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) throw e;
      videoId = null; // deleted, or it belongs to another account: start over
    }
  }
  if (!videoId) {
    const ext = v.name.toLowerCase().split('.').pop();
    const created = await api.createVideo({ filename: v.name, size: v.size, contentType: v.type || (ext === 'mov' ? 'video/quicktime' : 'video/mp4'), mode: o.mode, focus: o.focus, level: o.level });
    videoId = created.videoId;
    partSize = created.partSize;
    pending[fp] = { videoId, at: Date.now() };
    await savePending(pending);
  }
  await putParts(v, `/api/videos/${videoId}`, partSize, done, (sentBytes) => o.onProgress({ sentBytes, totalBytes: v.size, resumed }), o.cancel);
  await api.completeUpload(videoId);
  await forget(v);
  return videoId;
}

// ---- a new source for the highlight reel: the same parts, sent to the reel's own upload ----
export const REEL_MAX_BYTES = 300 * 1024 ** 2;

/**
 * Uploads a video from the phone as a source of the member's highlight reel. Resolves with the source id.
 * Rejects with Cancelled or ApiError; an upload that did not finish is removed from the draft (when the server can be reached).
 */
export async function uploadReelSource(v: PickedVideo, o: { onProgress: (sentBytes: number, totalBytes: number) => void; cancel: Canceller }): Promise<string> {
  const ext = v.name.toLowerCase().split('.').pop();
  const made = await api.reelUploadStart(v.name, v.size, v.type || (ext === 'mov' ? 'video/quicktime' : 'video/mp4'));
  try {
    await putParts(v, `/api/reel/sources/${made.id}`, made.partSize, new Set(), (sent) => o.onProgress(sent, v.size), o.cancel);
    if (o.cancel.cancelled) throw new Cancelled();
    await api.reelUploadComplete(made.id);
  } catch (e) {
    await api.reelRemoveSource(made.id).catch(() => undefined);
    throw e;
  }
  return made.id;
}
