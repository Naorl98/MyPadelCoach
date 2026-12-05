// Members: the own profile (Me), other members' profiles, follows, and the level estimate.
import type { ProfileReel } from '@/features/reels/types';
import type { Court } from '@/features/venues/types';

export interface Level { level: number; bySkill: Record<string, number>; priority: string; strengths: string[]; source: 'questionnaire'; clips: number; assessedAt: number }
export interface Me {
  id: string; registered: boolean; username: string | null; displayName: string | null; email: string | null; emailVerified: boolean; mailAvailable: boolean; pendingEmail: string | null;
  city: string | null; age: number | null; gender: string | null; hand: string | null; style: string | null; visibility: Record<string, boolean>;
  level: Level | null; courts: Court[]; videoCount: number;
  isPrivate: boolean; avatarUrl: string | null; social: { followers: number; following: number; requests: number; posts: number }; deletionEnabled: boolean;
  /** May review venues and moderate venue communities. Absent on older servers. */
  isAdmin?: boolean;
}
export type FollowState = 'none' | 'pending' | 'active';
export interface PublicProfile {
  username: string; displayName: string; avatarUrl: string | null; isPrivate: boolean; isMe: boolean;
  following: FollowState; followsMe: boolean; blockedByMe: boolean; canSeePosts: boolean;
  counts: { followers: number; following: number; posts: number };
  /** a private profile seen by someone who is not an approved follower: every detail field below is null */
  restricted: boolean;
  city: string | null; age: number | null; gender: string | null; hand: string | null; style: string | null;
  level: { level: number; source: string } | null; courts: Court[] | null; videoCount: number | null;
  /** The member's published highlight reel, as links issued to this viewer; null when there is none for them. */
  reel?: ProfileReel | null;
}
export interface Person { username: string; name: string; avatarUrl: string | null }
export interface ListedUser extends Person { isMe: boolean; following: FollowState }
export interface FollowRequest extends Person { at: number }
/** The legal documents settings links to. */
export type LegalDoc = 'terms' | 'privacy' | 'community' | 'accessibility';
