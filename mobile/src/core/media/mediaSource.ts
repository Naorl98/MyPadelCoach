import type { HttpClient } from '../http/HttpClient';

export interface MediaSource { uri: string; headers: Record<string, string> }

/** An address the server gave (`/api/market/…/photos/front?r=3`) as an image or video source with the session attached. */
export const mediaSource = (http: HttpClient, path: string | null | undefined): MediaSource | null =>
  (path ? { uri: http.url(path), headers: http.authHeaders() } : null);
