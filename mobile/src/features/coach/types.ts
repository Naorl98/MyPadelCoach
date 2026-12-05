// Video analysis ("המאמן שלי"). Switched off in the app (config.features.coach); kept for when it returns.
import type { Identity, Report } from '@/legacy/shared/coach/types';
import type { CalibrationCheck, MarkedPoint } from '@/legacy/shared/court';

export type VideoStatus = 'uploading' | 'uploaded' | 'processing' | 'needs_identity' | 'analyzing' | 'ready' | 'failed';
export type Mode = 'good' | 'bad' | 'open' | 'points' | 'match';

export interface VideoListItem {
  id: string; title: string; kind: 'clip' | 'match'; mode: Mode; status: VideoStatus; status_detail: string | null;
  duration: number | null; created_at: number; job_status: string | null; job_progress: number | null;
  job_retryable: number | null; needs_confirmation: number | null; findings_n: number | null; headline: string | null; general: number | null;
  court_status: 'ok' | 'partial' | 'missing' | null; points_limited: number; shared_from: string | null; shared_with: number;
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
    identity: Identity | null; analysisRev: number; quality: Record<string, any> | null; createdAt: number; shared?: boolean;
  };
  job: { id: string; type: string; status: string; stage: string | null; progress: number; attempts: number; maxAttempts: number; error: string | null; retryable: boolean; updatedAt: number } | null;
  points: PointRow[];
  report: { rev: number; current: boolean; data: Report } | null;
}
export interface SelectionTrack {
  id: number; start: number; end: number; n: number; side: 'near' | 'far' | null; on_court_frac: number;
  /** A player of the filmed court (false: another court or a passer-by; null: undecided). Absent on older videos. */
  member?: boolean | null;
  thumb: { file: string; t: number; box: number[] } | null;
  /** [t, x1, y1, x2, y2] sampled about once per second, for overlays and tap-to-select */
  path: [number, number, number, number, number][];
}
export interface Selection {
  video: { duration: number; width: number; height: number };
  keyframes: { t: number; file: string }[];
  tracks: SelectionTrack[];
  /** The people of the filmed court, each with their track fragments. Absent on older videos. */
  players?: { slot: string; side: 'near' | 'far'; tracks: number[]; seconds: number }[];
  picker_t?: number | null;
  court: { start: number; end: number; lines: number[][][] }[];
}
/** Camera segments with how each is calibrated, and the manual markings saved so far. */
export interface CalibrationState {
  width: number; height: number;
  segments: { start: number; end: number; static: boolean; source: 'auto' | 'manual' | null }[];
  manual: { start: number; end: number; t: number; points: MarkedPoint[]; check: CalibrationCheck; support: [number, number] }[];
}
export interface ShareItem { id: string; created_at: number; expires_at: number; accepted_at: number | null; partner: string | null }
