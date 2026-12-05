// The member's highlight reel: its sources, the edit, rendering and publishing.
import type { HttpClient } from '@/core/http/HttpClient';
import type { MyReel, ReelVideo } from './types';

export class ReelsApi {
  constructor(private readonly http: HttpClient) {}

  readonly reel = () => this.http.request<{ reel: MyReel | null }>('GET', '/api/reel');
  readonly reelVideos = () => this.http.request<{ videos: ReelVideo[] }>('GET', '/api/reel/videos');
  readonly reelAddVideos = (videoIds: string[]) => this.http.request<{ reel: MyReel }>('POST', '/api/reel/sources', { videoIds });
  readonly reelUploadStart = (filename: string, size: number, contentType: string) =>
    this.http.request<{ id: string; partSize: number; parts: number }>('POST', '/api/reel/sources/upload', { filename, size, contentType });
  readonly reelUploadComplete = (id: string) => this.http.request<{ status: string }>('POST', `/api/reel/sources/${id}/complete`);
  readonly reelRemoveSource = (id: string) => this.http.request<{ reel: MyReel }>('DELETE', `/api/reel/sources/${id}`);
  /** Saves the edit and starts a render. `auto`: let the app choose the excerpts again. */
  readonly reelRender = (b: { auto?: boolean; segments?: { sourceId: string; start: number; end: number }[]; mute?: boolean }) =>
    this.http.request<{ reel: MyReel }>('POST', '/api/reel/render', b);
  readonly reelRetry = () => this.http.request<{ reel: MyReel }>('POST', '/api/reel/retry');
  /** Publishes the render the owner has just watched (its token), with their confirmation that they may share the footage. */
  readonly reelPublish = (token: string) => this.http.request<{ reel: MyReel }>('POST', '/api/reel/publish', { confirmRights: true, token });
  readonly reelUnpublish = () => this.http.request<{ reel: MyReel }>('POST', '/api/reel/unpublish');
  readonly reelDiscardDraft = () => this.http.request<{ reel: MyReel }>('DELETE', '/api/reel/draft');
}
