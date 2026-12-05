// The feed, posts (create, upload, publish, edit, delete), likes and comments.
import type { HttpClient } from '@/core/http/HttpClient';
import type { UploadService } from '@/core/upload/UploadService';
import type { Comment, Post } from './types';

export class FeedApi {
  constructor(private readonly http: HttpClient, private readonly uploads: UploadService) {}

  readonly feed = (cursor: string | null, user?: string) =>
    this.http.request<{ posts: Post[]; next: string | null }>('GET', `/api/feed?${cursor ? `cursor=${cursor}&` : ''}${user ? `user=${encodeURIComponent(user)}` : ''}`);
  readonly myPosts = () => this.http.request<{ posts: Post[] }>('GET', '/api/posts/mine');
  readonly post = (id: string) => this.http.request<{ post: Post }>('GET', `/api/posts/${id}`);
  readonly createPost = (b: Record<string, unknown>) => this.http.request<{ id: string; partSize?: number; parts?: number }>('POST', '/api/posts', b);
  /** Sends the clip's file as the source of post `postId`, in the part size the server named. `onSent` gets the bytes sent so far. */
  readonly uploadPostFile = (postId: string, file: { uri: string; size: number }, partSize: number, onSent: (bytes: number) => void) =>
    this.uploads.putParts(`/api/posts/${postId}`, file, partSize, { onSent });
  readonly completePost = (id: string) => this.http.request<{ status: string }>('POST', `/api/posts/${id}/complete`);
  readonly patchPost = (id: string, b: { caption?: string; courtId?: string | null }) => this.http.request<{ post: Post }>('PATCH', `/api/posts/${id}`, b);
  readonly publishPost = (id: string) => this.http.request<{ status: string }>('POST', `/api/posts/${id}/publish`, { confirmRights: true });
  readonly unpublishPost = (id: string) => this.http.request<{ status: string }>('POST', `/api/posts/${id}/unpublish`);
  readonly retryPost = (id: string) => this.http.request<{ status: string }>('POST', `/api/posts/${id}/retry`);
  readonly deletePost = (id: string) => this.http.request<{ ok: true }>('DELETE', `/api/posts/${id}`);
  readonly like = (id: string, on: boolean) => this.http.request<{ liked: boolean; likes: number }>(on ? 'PUT' : 'DELETE', `/api/posts/${id}/like`);
  readonly comments = (id: string, after: number) => this.http.request<{ comments: Comment[]; next: number | null }>('GET', `/api/posts/${id}/comments?after=${after}`);
  readonly addComment = (id: string, b: { body: string; parentId: string | null; kind: 'comment' | 'feedback'; atS: number | null }) =>
    this.http.request<{ id: string }>('POST', `/api/posts/${id}/comments`, b);
  readonly deleteComment = (id: string) => this.http.request<{ ok: true }>('DELETE', `/api/comments/${id}`);
}
