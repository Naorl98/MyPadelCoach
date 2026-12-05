// Resumable multipart upload. Parts are PUT one at a time with retries; completed parts are recorded
// server-side, so an interrupted upload (tab closed, network drop) resumes by re-selecting the same file.
import { api, ApiError, Mode } from './api';

const LS_KEY = 'mpc.uploads.v1';
type Pending = Record<string, { videoId: string; createdAt: number }>;

export const fingerprint = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;

function loadPending(): Pending {
  try { return JSON.parse(localStorage.getItem(LS_KEY) || '{}'); } catch { return {}; }
}
function savePending(p: Pending) {
  try { localStorage.setItem(LS_KEY, JSON.stringify(p)); } catch { /* storage unavailable: upload still works, resume does not */ }
}
export function forgetUpload(f: File) {
  const p = loadPending();
  delete p[fingerprint(f)];
  savePending(p);
}
/** Video id of an unfinished upload of this exact file, if any. */
export function pendingUploadFor(f: File): string | null {
  return loadPending()[fingerprint(f)]?.videoId ?? null;
}

export const MAX_BYTES = 8 * 1024 ** 3;
export type FileProblem = 'type' | 'size' | 'empty';
export function validateFile(f: File): FileProblem | null {
  const ext = f.name.toLowerCase().split('.').pop() ?? '';
  if (!['mp4', 'mov', 'm4v'].includes(ext) && !['video/mp4', 'video/quicktime', 'video/x-m4v'].includes(f.type)) return 'type';
  if (f.size === 0) return 'empty';
  if (f.size > MAX_BYTES) return 'size';
  return null;
}

export interface UploadProgress { sentBytes: number; totalBytes: number; resumed: boolean }
export interface UploadOptions { mode: Mode; focus: string[]; level: string; onProgress: (p: UploadProgress) => void; signal?: AbortSignal; onVideoId?: (id: string) => void }

function putPart(url: string, blob: Blob, onBytes: (n: number) => void, signal?: AbortSignal): Promise<void> {
  // XMLHttpRequest gives real byte-level upload progress (fetch does not, in Safari)
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => onBytes(e.loaded);
    xhr.onload = () => (xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new ApiError(xhr.status, 'part_failed')));
    xhr.onerror = () => reject(new ApiError(0, 'network'));
    xhr.onabort = () => reject(new DOMException('aborted', 'AbortError'));
    signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(blob);
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function uploadVideo(file: File, o: UploadOptions): Promise<string> {
  const fp = fingerprint(file);
  const pending = loadPending();
  let videoId: string | null = pending[fp]?.videoId ?? null;
  let partSize = 0;
  let done = new Set<number>();
  let resumed = false;
  if (videoId) {
    try {
      const st = await api.uploadState(videoId);
      if (st.status === 'uploading' && st.size === file.size) {
        partSize = st.partSize;
        done = new Set(st.uploadedParts);
        resumed = done.size > 0;
      } else if (st.status !== 'uploading') {
        forgetUpload(file); // already completed earlier
        return videoId;
      } else videoId = null;
    } catch {
      videoId = null; // deleted or belongs to another session: start over
    }
  }
  if (!videoId) {
    const created = await api.createVideo({ filename: file.name, size: file.size, contentType: file.type || 'video/mp4', mode: o.mode, focus: o.focus, level: o.level });
    videoId = created.videoId;
    partSize = created.partSize;
    pending[fp] = { videoId, createdAt: Date.now() };
    savePending(pending);
  }
  o.onVideoId?.(videoId);
  const total = Math.ceil(file.size / partSize);
  const sizeOf = (n: number) => (n < total ? partSize : file.size - partSize * (total - 1));
  let base = [...done].reduce((s, n) => s + sizeOf(n), 0);
  o.onProgress({ sentBytes: base, totalBytes: file.size, resumed });
  for (let n = 1; n <= total; n++) {
    if (done.has(n)) continue;
    const blob = file.slice((n - 1) * partSize, Math.min(file.size, n * partSize));
    for (let attempt = 1; ; attempt++) {
      if (o.signal?.aborted) throw new DOMException('aborted', 'AbortError');
      try {
        await putPart(`/api/videos/${videoId}/parts/${n}`, blob, (b) => o.onProgress({ sentBytes: base + b, totalBytes: file.size, resumed }), o.signal);
        break;
      } catch (e) {
        if (e instanceof DOMException) throw e;
        const status = e instanceof ApiError ? e.status : 0;
        const transient = status === 0 || status >= 500 || status === 429;
        if (!transient || attempt >= 5) throw e;
        await sleep(1000 * 2 ** (attempt - 1));
      }
    }
    base += blob.size;
    o.onProgress({ sentBytes: base, totalBytes: file.size, resumed });
  }
  await api.completeUpload(videoId);
  forgetUpload(file);
  return videoId;
}

/** Upload for a feed post: same parts and retries, without cross-session resume (feed files are small). */
export async function uploadPostFile(file: File, postId: string, partSize: number, onSent: (bytes: number) => void): Promise<void> {
  const total = Math.ceil(file.size / partSize);
  let base = 0;
  for (let n = 1; n <= total; n++) {
    const blob = file.slice((n - 1) * partSize, Math.min(file.size, n * partSize));
    for (let attempt = 1; ; attempt++) {
      try {
        await putPart(`/api/posts/${postId}/parts/${n}`, blob, (b) => onSent(base + b));
        break;
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0;
        if (!(status === 0 || status >= 500 || status === 429) || attempt >= 5) throw e;
        await sleep(1000 * 2 ** (attempt - 1));
      }
    }
    base += blob.size;
    onSent(base);
  }
}

/** A source video for the highlight reel: the same part protocol, into the owner's draft. */
export async function uploadReelFile(file: File, sourceId: string, partSize: number, onSent: (bytes: number) => void, signal?: AbortSignal): Promise<void> {
  const total = Math.ceil(file.size / partSize);
  let base = 0;
  for (let n = 1; n <= total; n++) {
    const blob = file.slice((n - 1) * partSize, Math.min(file.size, n * partSize));
    for (let attempt = 1; ; attempt++) {
      try {
        await putPart(`/api/reel/sources/${sourceId}/parts/${n}`, blob, (b) => onSent(base + b), signal);
        break;
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0;
        if (signal?.aborted || !(status === 0 || status >= 500 || status === 429) || attempt >= 5) throw e;
        await sleep(1000 * 2 ** (attempt - 1));
      }
    }
    base += blob.size;
    onSent(base);
  }
}
