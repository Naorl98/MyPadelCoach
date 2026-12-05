// Video analysis: uploads for analysis, their state and report, player selection, rallies, and sharing an analysis
// with a partner. Switched off in the app (config.features.coach); kept for when it returns.
import type { HttpClient } from '@/core/http/HttpClient';
import type { Identity } from '@/legacy/shared/coach/types';
import type { CalibrationState, Mode, Selection, ShareItem, VideoDetail, VideoListItem } from './types';

export class CoachApi {
  constructor(private readonly http: HttpClient) {}

  /** Whether the server can store uploads (`storage`), checked before offering an analysis upload. */
  readonly health = () => this.http.request<{ ok: boolean; env: string; storage: boolean }>('GET', '/api/health');
  readonly listVideos = () => this.http.request<{ videos: VideoListItem[] }>('GET', '/api/videos');
  readonly createVideo = (b: { filename: string; size: number; contentType: string; mode: Mode; focus: string[]; level: string }) =>
    this.http.request<{ videoId: string; partSize: number; parts: number }>('POST', '/api/videos', b);
  readonly uploadState = (id: string) => this.http.request<{ status: string; partSize: number; size: number; uploadedParts: number[] }>('GET', `/api/videos/${id}/upload`);
  readonly completeUpload = (id: string) => this.http.request<{ status: string; jobId: string | null }>('POST', `/api/videos/${id}/complete`);
  readonly video = (id: string) => this.http.request<VideoDetail>('GET', `/api/videos/${id}`);
  readonly selection = (id: string) => this.http.request<Selection>('GET', `/api/videos/${id}/selection`);
  readonly mediaUrls = (id: string, names: string[]) =>
    this.http.request<{ urls: Record<string, string>; expiresIn: number }>('GET', `/api/videos/${id}/media-urls?names=${encodeURIComponent(names.join(','))}`);
  readonly setIdentity = (id: string, identity: Identity) => this.http.request<{ ok: true }>('POST', `/api/videos/${id}/identity`, identity);
  readonly setPoints = (id: string, points: { id?: string; start: number; end: number; confirmed?: boolean }[]) =>
    this.http.request<{ ok: true; changed: string[] }>('PUT', `/api/videos/${id}/points`, { points });
  readonly rerunPoint = (id: string, pointId: string) => this.http.request<{ ok: true }>('POST', `/api/videos/${id}/points/${pointId}/rerun`);
  readonly calibration = (id: string) => this.http.request<CalibrationState>('GET', `/api/videos/${id}/calibration`);
  readonly retry = (id: string) => this.http.request<{ ok: true }>('POST', `/api/videos/${id}/retry`);
  readonly cancel = (id: string) => this.http.request<{ ok: true; cancelled: boolean }>('POST', `/api/videos/${id}/cancel`);
  readonly remove = (id: string) => this.http.request<{ ok: true }>('DELETE', `/api/videos/${id}`);
  readonly shares = (id: string) => this.http.request<{ shares: ShareItem[] }>('GET', `/api/videos/${id}/shares`);
  readonly createShare = (id: string) => this.http.request<{ id: string; token: string; url: string; expiresAt: number }>('POST', `/api/videos/${id}/shares`);
  readonly revokeShare = (id: string, shareId: string) => this.http.request<{ ok: true }>('DELETE', `/api/videos/${id}/shares/${shareId}`);
  readonly invite = (token: string) =>
    this.http.request<{ ownerName: string | null; duration: number | null; createdAt: number; own: boolean; acceptedVideoId: string | null }>('GET', `/api/shares/${token}`);
  readonly acceptInvite = (token: string) => this.http.request<{ videoId: string }>('POST', `/api/shares/${token}/accept`);
}
