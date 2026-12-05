// Conversations (direct, group, venue community), messages and match proposals (games).
import type { Venue } from '@/features/venues/types';

/** `username` and `name` are null when the account was deleted. */
export interface ChatUser { username: string | null; name: string | null }
export interface ConvItem {
  id: string; kind: 'direct' | 'group'; title: string; peer: ChatUser | null; state: 'active' | 'requested' | 'invited'; role: string; unread: number; inviter: string | null; members: number | null;
  last: { kind: string; body: string; mine: boolean } | null; at: number;
  /** set when this group is a venue's community */
  venue?: { id: string; name: string; city: string | null; closed: boolean } | null; muted?: boolean;
}
export interface ConvInfo {
  id: string; kind: 'direct' | 'group'; title: string; state: 'active' | 'requested' | 'invited'; role: 'owner' | 'member'; inviter: string | null;
  peer: (ChatUser & { state: string; blocked: boolean }) | null; members: (ChatUser & { role: string; state: string; me: boolean })[]; membersCount: number;
  /** a venue community: the venue card and its quick actions */
  venue?: Venue | null; muted?: boolean;
}
export interface SharedPost { id?: string; caption?: string; duration?: number | null; author?: string | null; posterUrl?: string; unavailable?: boolean }
/** A racket listing linked from a chat message, as this reader may see it now. */
export type ListingCard = { id: string; brand: string; model: string; priceIls: number | null; status: 'draft' | 'published' | 'sold'; photoUrl: string | null; unavailable?: undefined } | { unavailable: true };
export interface Msg { id: number; kind: 'text' | 'post' | 'game' | 'system'; body: string; hidden: boolean; at: number; mine: boolean; author: ChatUser; post?: SharedPost; listing?: ListingCard; gameId?: string }
export interface Game {
  id: string; court: { id: string; name: string; city: string | null }; startsAt: number; capacity: number; note: string; status: 'open' | 'cancelled';
  /** what the card shows; absent on older servers */
  state?: 'open' | 'full' | 'expired' | 'cancelled'; courtNo?: string | null; level?: string | null;
  organizer: ChatUser; isOrganizer: boolean; players: ChatUser[]; joined: boolean; left: number; updatedAt: number;
}
export interface MsgPage { messages: Msg[]; games: Game[]; more: boolean; state: string; peerState: string | null; now: number }
/** `courtId` is ignored inside a venue community: a proposal made there is at that venue. */
export interface GameIn { courtId?: string; startsAt: string; capacity: number; note: string; courtNo?: string | null; level?: string | null }
