// A match video on its way to the server, with the server's resumable multipart protocol: the server names the
// part size, parts are recorded server-side, so an interrupted upload continues when the same file is chosen
// again. Sending the parts (retries, progress, cancelling, phone or browser) is core/upload's UploadService.
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { uploads } from '@/core/services';
import { Cancelled, cancel, canceller, type Canceller } from '@/core/upload';
import { ApiError, kv } from './app';
import { coachApi, type Mode } from '@/features/coach';
import { reelsApi } from '@/features/reels';

export { Cancelled, cancel, canceller, type Canceller };

const web = Platform.OS === 'web';
const KEY = 'vibora.uploads';
export const MAX_BYTES = 8 * 1024 ** 3;

export interface PickedVideo { uri: string; name: string; size: number; type: string; duration: number | null; blob?: Blob }
export type FileProblem = 'type' | 'size' | 'empty';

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

// ---- the parts ----
/** Sends parts `1..total` of the file to `${base}/parts/<n>`, skipping `done`. Rejects with Cancelled or ApiError. */
export function putParts(v: PickedVideo, base: string, partSize: number, done: Set<number>, onSent: (bytes: number) => void, c: Canceller): Promise<void> {
  return uploads.putParts(base, { uri: v.uri, size: v.size, blob: v.blob }, partSize, { done, onSent, cancel: c });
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
      const st = await coachApi.uploadState(videoId);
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
    const created = await coachApi.createVideo({ filename: v.name, size: v.size, contentType: v.type || (ext === 'mov' ? 'video/quicktime' : 'video/mp4'), mode: o.mode, focus: o.focus, level: o.level });
    videoId = created.videoId;
    partSize = created.partSize;
    pending[fp] = { videoId, at: Date.now() };
    await savePending(pending);
  }
  await putParts(v, `/api/videos/${videoId}`, partSize, done, (sentBytes) => o.onProgress({ sentBytes, totalBytes: v.size, resumed }), o.cancel);
  await coachApi.completeUpload(videoId);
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
  const made = await reelsApi.reelUploadStart(v.name, v.size, v.type || (ext === 'mov' ? 'video/quicktime' : 'video/mp4'));
  try {
    await putParts(v, `/api/reel/sources/${made.id}`, made.partSize, new Set(), (sent) => o.onProgress(sent, v.size), o.cancel);
    if (o.cancel.cancelled) throw new Cancelled();
    await reelsApi.reelUploadComplete(made.id);
  } catch (e) {
    await reelsApi.reelRemoveSource(made.id).catch(() => undefined);
    throw e;
  }
  return made.id;
}
