// Feed posts (short clips) and their comments.
import type { Court } from '@/features/venues/types';

export interface PostFinding { type: string; title: string; interpretation: string; action: string; confidence: string; start: number; end: number }
export interface Post {
  id: string; mine: boolean; status: 'uploading' | 'processing' | 'draft' | 'published' | 'unpublished' | 'failed'; statusDetail: string | null;
  author: { username: string; name: string; avatarUrl: string | null }; caption: string; court: Court | null; duration: number | null; width: number | null; height: number | null;
  findings: PostFinding[]; likes: number; liked: boolean; comments: number; createdAt: number; publishedAt: number | null; clipUrl: string | null; posterUrl: string | null;
}
export interface Comment { id: string; parentId: string | null; kind: 'comment' | 'feedback'; atS: number | null; body: string; deleted: boolean; createdAt: number; mine: boolean; author: { username: string; name: string; avatarUrl: string | null } }
