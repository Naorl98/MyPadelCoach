// The own profile, other members' profiles, follows, privacy, the profile picture and the level estimate.
import type { HttpClient } from '@/core/http/HttpClient';
import type { UploadService } from '@/core/upload/UploadService';
import type { FollowRequest, FollowState, ListedUser, Level, Me, PublicProfile } from './types';

export class ProfileApi {
  constructor(private readonly http: HttpClient, private readonly uploads: UploadService) {}

  readonly saveProfile = (b: Record<string, unknown>) => this.http.request<Me>('PUT', '/api/profile', b);
  readonly publicProfile = (username: string) => this.http.request<PublicProfile>('GET', `/api/users/${encodeURIComponent(username)}`);
  readonly follow = (username: string, on: boolean) => this.http.request<{ following: FollowState }>(on ? 'PUT' : 'DELETE', `/api/users/${encodeURIComponent(username)}/follow`);
  readonly userList = (username: string, kind: 'followers' | 'following') => this.http.request<{ users: ListedUser[] }>('GET', `/api/users/${encodeURIComponent(username)}/${kind}`);
  readonly followRequests = () => this.http.request<{ requests: FollowRequest[] }>('GET', '/api/follows/requests');
  readonly answerFollowRequest = (username: string, accept: boolean) =>
    this.http.request<{ ok: true }>('POST', `/api/follows/requests/${encodeURIComponent(username)}/${accept ? 'accept' : 'decline'}`);
  readonly removeFollower = (username: string) => this.http.request<{ ok: true }>('DELETE', `/api/followers/${encodeURIComponent(username)}`);
  readonly setPrivacy = (isPrivate: boolean) => this.http.request<{ isPrivate: boolean }>('PUT', '/api/privacy', { isPrivate });
  /** `uri`: a JPEG already prepared on the device (lib/photo toJpeg). */
  readonly uploadAvatar = (uri: string, onProgress?: (fraction: number) => void) =>
    this.uploads.putFile<{ avatarUrl: string }>('/api/profile/avatar', { uri }, 'image/jpeg', { onProgress: onProgress && ((sent, total) => onProgress(total > 0 ? sent / total : 0)) });
  readonly removeAvatar = () => this.http.request<{ avatarUrl: null }>('DELETE', '/api/profile/avatar');
  /** The five-question level estimate. Not offered in the app yet. */
  readonly saveLevel = (answers: Record<string, number>) => this.http.request<{ level: Level }>('POST', '/api/level', { answers });
}
