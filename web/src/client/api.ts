import type { Identity, Report } from '../shared/coach/types';
import type { CalibrationCheck, MarkedPoint } from '../shared/court';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string, public data?: unknown) {
    super(message || code);
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, (data as any).error ?? 'error', (data as any).message, data);
  return data as T;
}

export type VideoStatus = 'uploading' | 'uploaded' | 'processing' | 'needs_identity' | 'analyzing' | 'ready' | 'failed';
export type Mode = 'good' | 'bad' | 'open' | 'points' | 'match';

export interface VideoListItem {
  id: string; title: string; kind: 'clip' | 'match'; mode: Mode; status: VideoStatus; status_detail: string | null;
  duration: number | null; created_at: number; job_status: string | null; job_progress: number | null;
}
export interface PointRow {
  id: string; idx: number; start_s: number; end_s: number; source: 'auto' | 'user'; confidence: string | null;
  play_json: string | null;
  status: 'pending' | 'analyzed' | 'partial' | 'skipped' | 'unconfirmed' | 'failed'; status_detail: string | null; rev: number;
}
export interface VideoDetail {
  video: {
    id: string; title: string; filename: string; size: number; kind: 'clip' | 'match'; mode: Mode; level: string; focus: string[];
    status: VideoStatus; statusDetail: string | null; duration: number | null; width: number | null; height: number | null;
    identity: Identity | null; analysisRev: number; quality: Record<string, any> | null; createdAt: number;
  };
  job: { id: string; type: string; status: string; stage: string | null; progress: number; attempts: number; maxAttempts: number; error: string | null; retryable: boolean; updatedAt: number } | null;
  points: PointRow[];
  report: { rev: number; current: boolean; data: Report } | null;
}
export interface SelectionTrack {
  id: number; start: number; end: number; n: number; side: 'near' | 'far' | null; on_court_frac: number;
  thumb: { file: string; t: number; box: number[] } | null;
  /** [t, x1, y1, x2, y2] sampled about once per second, for overlays and tap-to-select */
  path: [number, number, number, number, number][];
}
export interface Selection {
  video: { duration: number; width: number; height: number };
  keyframes: { t: number; file: string }[];
  tracks: SelectionTrack[];
  court: { start: number; end: number; lines: number[][][] }[];
}

/** Camera segments with how each is calibrated, and the manual markings saved so far. */
export interface CalibrationState {
  width: number; height: number;
  segments: { start: number; end: number; static: boolean; source: 'auto' | 'manual' | null }[];
  manual: { start: number; end: number; t: number; points: MarkedPoint[]; check: CalibrationCheck; support: [number, number] }[];
}

let sessionReady: Promise<unknown> | null = null;
/** Make sure the device session cookie exists before the first authenticated call. */
export function ensureSession() {
  sessionReady ??= request('GET', '/api/session').catch((e) => { sessionReady = null; throw e; });
  return sessionReady;
}

export const api = {
  health: () => request<{ ok: boolean; env: string; storage: boolean }>('GET', '/api/health'),
  listVideos: async () => (await ensureSession(), request<{ videos: VideoListItem[] }>('GET', '/api/videos')),
  createVideo: async (b: { filename: string; size: number; contentType: string; mode: Mode; focus: string[]; level: string }) =>
    (await ensureSession(), request<{ videoId: string; partSize: number; parts: number }>('POST', '/api/videos', b)),
  uploadState: (id: string) => request<{ status: string; partSize: number; size: number; uploadedParts: number[] }>('GET', `/api/videos/${id}/upload`),
  completeUpload: (id: string) => request<{ status: string; jobId: string | null }>('POST', `/api/videos/${id}/complete`),
  video: async (id: string) => (await ensureSession(), request<VideoDetail>('GET', `/api/videos/${id}`)),
  selection: (id: string) => request<Selection>('GET', `/api/videos/${id}/selection`),
  mediaUrls: (id: string, names: string[]) => request<{ urls: Record<string, string>; expiresIn: number }>('GET', `/api/videos/${id}/media-urls?names=${encodeURIComponent(names.join(','))}`),
  setIdentity: (id: string, identity: Identity) => request<{ ok: true }>('POST', `/api/videos/${id}/identity`, identity),
  setPoints: (id: string, points: { id?: string; start: number; end: number; confirmed?: boolean }[]) => request<{ ok: true; changed: string[] }>('PUT', `/api/videos/${id}/points`, { points }),
  rerunPoint: (id: string, pointId: string) => request<{ ok: true }>('POST', `/api/videos/${id}/points/${pointId}/rerun`),
  calibration: (id: string) => request<CalibrationState>('GET', `/api/videos/${id}/calibration`),
  saveCalibration: (id: string, t: number, points: MarkedPoint[]) => request<CalibrationState>('POST', `/api/videos/${id}/calibration`, { t, points }),
  clearCalibration: (id: string) => request<CalibrationState>('DELETE', `/api/videos/${id}/calibration`),
  retry: (id: string) => request<{ ok: true }>('POST', `/api/videos/${id}/retry`),
  cancel: (id: string) => request<{ ok: true; cancelled: boolean }>('POST', `/api/videos/${id}/cancel`),
  remove: (id: string) => request<{ ok: true }>('DELETE', `/api/videos/${id}`),
};
