import type { Identity, Report } from '../shared/coach/types';
import type { CalibrationCheck, MarkedPoint } from '../shared/court';
import type { Angle } from '../shared/rackets';

export type { Angle };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message?: string, public data?: unknown) {
    super(message || code);
  }
}

async function request<T>(method: string, path: string, body?: unknown, raw?: Blob): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: raw ? { 'content-type': raw.type || 'image/jpeg' } : body === undefined ? undefined : { 'content-type': 'application/json' },
      body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    });
  } catch {
    throw new ApiError(0, 'network');
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && (data as any).error === 'sign_in_required') dispatchEvent(new Event('mpc-signed-out'));
  if (!res.ok) throw new ApiError(res.status, (data as any).error ?? 'error', (data as any).message, data);
  return data as T;
}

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

/** Sessions are created only by signing in; kept so callers need not change. */
export const ensureSession = () => Promise.resolve();

export interface Court { id: string; name: string; city: string | null; status?: 'active' | 'suggested' }
export interface Level { level: number; bySkill: Record<string, number>; priority: string; strengths: string[]; source: 'questionnaire'; clips: number; assessedAt: number }
export interface Me {
  id: string; registered: boolean; username: string | null; displayName: string | null; email: string | null; emailVerified: boolean; mailAvailable: boolean; pendingEmail: string | null;
  city: string | null; age: number | null; gender: string | null; hand: string | null; style: string | null; visibility: Record<string, boolean>;
  level: Level | null; courts: Court[]; videoCount: number;
  isPrivate: boolean; avatarUrl: string | null; social: { followers: number; following: number; requests: number; posts: number }; deletionEnabled: boolean;
  /** May review venues and moderate venue communities. Absent on older servers. */
  isAdmin?: boolean;
}
/** Who is looking at the app: nobody signed in, an account that still has to verify its address, or a member. */
export type Who =
  | { state: 'none'; deviceAnalyses: number; mailAvailable: boolean }
  | { state: 'unverified'; email: string | null; displayName: string | null; mailAvailable: boolean; codeSent: boolean; resendIn: number }
  | ({ state: 'verified' } & Me);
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
// ---- highlight reel ("סרטון התדמית שלי") ----
export interface ProfileReel { videoUrl: string; posterUrl: string; duration: number | null; width: number | null; height: number | null; publishedAt: number | null }
/** One excerpt of a source video, in seconds of that source. `uncertain`: chosen from sound or movement only, nobody confirmed it is play. */
export interface ReelSeg { sourceId: string; start: number; end: number; uncertain?: boolean; why?: string }
export interface ReelCand { start: number; end: number; score: number; uncertain: boolean; why: string; visible?: number | null }
export interface ReelSource {
  id: string; kind: 'video' | 'upload'; videoId: string | null; title: string; status: 'uploading' | 'ready'; duration: number | null; hasAudio: boolean | null;
  /** an analysed video: whether the owner marked themselves in it (excerpts then prefer moments they are in view) */
  identified: boolean | null; candidates: ReelCand[];
}
export interface ReelLimits { before: number; after: number; minSeg: number; maxSeg: number; maxSegments: number; maxSeconds: number; target: [number, number]; maxSources: number }
export interface MyReel {
  status: 'empty' | 'queued' | 'rendering' | 'ready' | 'failed'; statusDetail: string | null; mute: boolean;
  /** the edit as saved: null until the first automatic creation finished */
  segments: ReelSeg[] | null; limits: ReelLimits; sources: ReelSource[];
  /** the last finished render. `stale`: older than the saved edit. `published`: this exact render is on the profile. */
  draft: { token: string; videoUrl: string; posterUrl: string; duration: number | null; width: number | null; height: number | null; segments: ReelSeg[]; stale: boolean; published: boolean } | null;
  published: { token: string; videoUrl: string; posterUrl: string; duration: number | null; publishedAt: number | null } | null;
}
export interface ReelVideo { id: string; title: string; duration: number | null; createdAt: number; identified: boolean; points: number }

// ---- venues and their communities ("קהילות מגרשים") ----
export interface VenueCommunity { id: string | null; members: number; joined: boolean; banned: boolean; muted: boolean; unread: number; openGames: number }
export type VenueDetailKey = 'address' | 'phone' | 'website' | 'booking_url' | 'booking_app_url' | 'location';
/** A venue as members see it: a field nobody verified is null, so every action shown has a checked destination. */
export interface Venue {
  id: string; name: string; nameHe: string | null; nameEn: string | null; city: string | null; description: string | null; closed: boolean; courtsN: number | null;
  address: string | null; location: { lat: number; lng: number } | null; phone: string | null; phoneHref: string | null;
  website: string | null; bookingUrl: string | null; bookingAppUrl: string | null;
  /** 'book': a link that books a court here ("הזמנת מגרש"). 'site': only the venue's website is known ("לאתר המתחם"). */
  booking: 'book' | 'site' | null;
  details: Partial<Record<VenueDetailKey, { source: string; verifiedAt: number | null; /** the booking system serves several branches */ shared?: boolean }>>;
  attribution: 'osm' | null;
}
export interface VenueListItem { id: string; name: string; nameHe: string | null; nameEn: string | null; city: string | null; address: string | null; closed: boolean; community: VenueCommunity }
export type VenueReportField = 'phone' | 'address' | 'booking' | 'website' | 'closed' | 'other';
export interface VenueCandidate {
  id: string; name: string; city: string | null; source: string; suggestedBy: string | null; createdAt: number; address: string | null; phone: string | null; website: string | null; bookingUrl: string | null;
  lat: number | null; lng: number | null; evidence: { note?: string | null; provider?: string; area?: string; query?: string; possibleDuplicateOf?: string | null } | null; external: { provider: string; id: string }[];
}
export interface VenueSync {
  intervalDays: 7 | 14 | 30; requestCap: number; osm: boolean; google: boolean; googleKey: boolean; googleSwitch: boolean;
  runs: { id: string; provider: string; trigger: string; status: string; step: number; requests: number; request_cap: number; results: number; matched: number; candidates: number; failures: number; error: string | null; started_at: number; finished_at: number | null }[];
  areas: { provider: string; area: string; query: string; results: number; capped: number; searched_at: number }[];
  gaps: { osm: string[]; google: string[]; capped: string[] };
}
export interface VenueAdmin {
  counts: { verified: number; closed: number; waiting: number; communities: number }; queue: VenueCandidate[]; sync: VenueSync;
  reports: { id: string; court_id: string; field: VenueReportField; note: string | null; created_at: number; name: string; city: string | null }[];
}
export interface VenueIn {
  name?: string; nameHe?: string | null; nameEn?: string | null; aliases?: string[]; city?: string | null; description?: string | null; address?: string | null; lat?: number | null; lng?: number | null;
  phone?: string | null; website?: string | null; bookingUrl?: string | null; bookingAppUrl?: string | null; courtsN?: number | null; source?: 'venue' | 'admin' | 'osm' | 'member';
}

export interface PostFinding { type: string; title: string; interpretation: string; action: string; confidence: string; start: number; end: number }
export interface Post {
  id: string; mine: boolean; status: 'uploading' | 'processing' | 'draft' | 'published' | 'unpublished' | 'failed'; statusDetail: string | null;
  author: { username: string; name: string; avatarUrl: string | null }; caption: string; court: Court | null; duration: number | null; width: number | null; height: number | null;
  findings: PostFinding[]; likes: number; liked: boolean; comments: number; createdAt: number; publishedAt: number | null; clipUrl: string | null; posterUrl: string | null;
}
export interface Comment { id: string; parentId: string | null; kind: 'comment' | 'feedback'; atS: number | null; body: string; deleted: boolean; createdAt: number; mine: boolean; author: { username: string; name: string; avatarUrl: string | null } }
export interface ShareItem { id: string; created_at: number; expires_at: number; accepted_at: number | null; partner: string | null }

/** `username` and `name` are null when the account was deleted. */
export interface ChatUser { username: string | null; name: string | null }
export interface Person { username: string; name: string; avatarUrl: string | null }
export interface ListedUser extends Person { isMe: boolean; following: FollowState }
export interface FollowRequest extends Person { at: number }
export interface SessionItem { id: number; current: boolean; label: string | null; createdAt: number; lastSeenAt: number }
export type ReportReason = 'privacy' | 'abuse' | 'spam' | 'other';
export type LegalDoc = 'terms' | 'privacy' | 'community' | 'accessibility';
export interface ConvItem { id: string; kind: 'direct' | 'group'; title: string; peer: ChatUser | null; state: 'active' | 'requested' | 'invited'; role: string; unread: number; inviter: string | null; members: number | null; last: { kind: string; body: string; mine: boolean } | null; at: number; /** set when this group is a venue's community */ venue?: { id: string; name: string; city: string | null; closed: boolean } | null; muted?: boolean }
export interface ConvInfo { id: string; kind: 'direct' | 'group'; title: string; state: 'active' | 'requested' | 'invited'; role: 'owner' | 'member'; inviter: string | null; peer: (ChatUser & { state: string; blocked: boolean }) | null; members: (ChatUser & { role: string; state: string; me: boolean })[]; membersCount: number; /** a venue community: the venue card and its quick actions */ venue?: Venue | null; muted?: boolean }
export interface SharedPost { id?: string; caption?: string; duration?: number | null; author?: string | null; posterUrl?: string; unavailable?: boolean }
/** A racket listing linked from a chat message, as this reader may see it now. */
export type ListingCard = { id: string; brand: string; model: string; priceIls: number | null; status: 'draft' | 'published' | 'sold'; photoUrl: string | null; unavailable?: undefined } | { unavailable: true };
export interface Msg { id: number; kind: 'text' | 'post' | 'game' | 'system'; body: string; hidden: boolean; at: number; mine: boolean; author: ChatUser; post?: SharedPost; listing?: ListingCard; gameId?: string }
export type Shape = 'round' | 'teardrop' | 'diamond' | 'unknown';
export type Condition = 'new' | 'like_new' | 'good' | 'fair' | 'worn';
export interface Listing {
  id: string; mine: boolean; status: 'draft' | 'published' | 'sold';
  brand: string; model: string; shape: Shape | null; priceIls: number | null; description: string;
  condition: Condition | null; damage: 'none_known' | 'has' | null; damageNote: string;
  matchesKind: 'exact' | 'approx' | 'unknown' | null; matchesN: number | null;
  seller: { username: string; name: string; avatarUrl: string | null };
  /** same-origin URLs usable in <img src>; null when the angle is missing */
  photos: Record<Angle, string | null>;
  /** `missingFields` is only filled for the owner */
  missingPhotos: Angle[]; missingFields: string[];
  createdAt: number; publishedAt: number | null; soldAt: number | null;
}
export type ListingIn = Partial<Pick<Listing, 'brand' | 'model' | 'shape' | 'priceIls' | 'description' | 'condition' | 'damage' | 'damageNote' | 'matchesKind' | 'matchesN'>>;
export interface Game { id: string; court: { id: string; name: string; city: string | null }; startsAt: number; capacity: number; note: string; status: 'open' | 'cancelled'; /** what the card shows; absent on older servers */ state?: 'open' | 'full' | 'expired' | 'cancelled'; courtNo?: string | null; level?: string | null; organizer: ChatUser; isOrganizer: boolean; players: ChatUser[]; joined: boolean; left: number; updatedAt: number }
export interface MsgPage { messages: Msg[]; games: Game[]; more: boolean; state: string; peerState: string | null; now: number }
/** `courtId` is ignored inside a venue community: a proposal made there is at that venue. */
export interface GameIn { courtId?: string; startsAt: string; capacity: number; note: string; courtNo?: string | null; level?: string | null }

/** A listing was changed on the server. Announced from here, not from the screen that asked: a save that lands
 *  after the member has already moved on (to the listing page, the marketplace, "my listings") still refreshes
 *  what they are looking at, so a screen never keeps showing the values from before the save. */
export const LISTING_CHANGED = 'ra-listing-changed';
// Plain callbacks, not DOM events: the native app shares this module and has no `window` to dispatch on.
const listingListeners = new Set<(id: string) => void>();
const changed = (id: string) => <T,>(r: T): T => { for (const f of [...listingListeners]) f(id); return r; };
/** Calls `f` whenever a listing changes (any listing when `id` is omitted). Returns the unsubscribe function. */
export function onListingChanged(f: () => void, id?: string): () => void {
  const h = (changedId: string) => { if (!id || changedId === id) f(); };
  listingListeners.add(h);
  return () => { listingListeners.delete(h); };
}

/** How a client reaches the server. The website uses same-origin fetch with the session cookie; the native app
 *  supplies its own (absolute URL, session from secure storage). `raw` is a binary body (a photo). */
export type Requester = <T>(method: string, path: string, body?: unknown, raw?: Blob) => Promise<T>;

export const makeApi = (request: Requester) => ({
  unread: () => request<{ unread: number; requests: number }>('GET', '/api/chat/unread'),
  chats: () => request<{ conversations: ConvItem[] }>('GET', '/api/chat'),
  chat: (id: string) => request<ConvInfo>('GET', `/api/chat/${id}`),
  chatDirect: (username: string, body?: string, postId?: string, listingId?: string) => request<{ id: string }>('POST', '/api/chat/direct', { username, body, postId, listingId }),
  market: (cursor: string | null, q: string, shape: Shape | '') => request<{ listings: Listing[]; next: string | null }>('GET', `/api/market?${new URLSearchParams({ ...(cursor ? { cursor } : {}), ...(q ? { q } : {}), ...(shape ? { shape } : {}) })}`),
  marketMine: () => request<{ listings: Listing[] }>('GET', '/api/market/mine'),
  listing: (id: string) => request<{ listing: Listing }>('GET', `/api/market/${id}`),
  createListing: (b: ListingIn) => request<{ listing: Listing }>('POST', '/api/market', b),
  patchListing: (id: string, b: ListingIn) => request<{ listing: Listing }>('PATCH', `/api/market/${id}`, b).then(changed(id)),
  /** `image` is already downscaled on the device (see photo.ts). */
  putListingPhoto: (id: string, angle: Angle, image: Blob) => request<{ angle: Angle; url: string }>('PUT', `/api/market/${id}/photos/${angle}`, undefined, image).then(changed(id)),
  deleteListingPhoto: (id: string, angle: Angle) => request<{ ok: true }>('DELETE', `/api/market/${id}/photos/${angle}`).then(changed(id)),
  listingAct: (id: string, act: 'publish' | 'sold' | 'unpublish') => request<{ status: Listing['status'] }>('POST', `/api/market/${id}/${act}`).then(changed(id)),
  deleteListing: (id: string) => request<{ ok: true }>('DELETE', `/api/market/${id}`).then(changed(id)),
  chatGroup: (title: string, usernames: string[]) => request<{ id: string; skipped: string[] }>('POST', '/api/chat/groups', { title, usernames }),
  chatMessages: (id: string, q: string) => request<MsgPage>('GET', `/api/chat/${id}/messages${q}`),
  chatSend: (id: string, b: { body?: string; postId?: string }) => request<{ id: number }>('POST', `/api/chat/${id}/messages`, b),
  chatRead: (id: string, upTo: number) => request<{ ok: true }>('POST', `/api/chat/${id}/read`, { upTo }),
  chatAnswer: (id: string, accept: boolean) => request<{ state: string }>('POST', `/api/chat/${id}/${accept ? 'accept' : 'decline'}`),
  chatLeave: (id: string) => request<{ state: string }>('POST', `/api/chat/${id}/leave`),
  chatRename: (id: string, title: string) => request<{ title: string }>('PATCH', `/api/chat/${id}`, { title }),
  chatInvite: (id: string, usernames: string[]) => request<{ skipped: string[] }>('POST', `/api/chat/${id}/members`, { usernames }),
  chatRemove: (id: string, username: string) => request<{ ok: true }>('DELETE', `/api/chat/${id}/members/${encodeURIComponent(username)}`),
  block: (username: string, on: boolean) => (on ? request<{ ok: true }>('POST', '/api/blocks', { username }) : request<{ ok: true }>('DELETE', `/api/blocks/${encodeURIComponent(username)}`)),
  report: (targetType: 'message' | 'user', targetId: string, reason: ReportReason, note?: string) => request<{ ok: true }>('POST', '/api/reports', { targetType, targetId, reason, note: note || undefined }),
  blocks: () => request<{ blocked: { username: string; name: string }[] }>('GET', '/api/blocks'),
  follow: (username: string, on: boolean) => request<{ following: FollowState }>(on ? 'PUT' : 'DELETE', `/api/users/${encodeURIComponent(username)}/follow`),
  userList: (username: string, kind: 'followers' | 'following') => request<{ users: ListedUser[] }>('GET', `/api/users/${encodeURIComponent(username)}/${kind}`),
  followRequests: () => request<{ requests: FollowRequest[] }>('GET', '/api/follows/requests'),
  answerFollowRequest: (username: string, accept: boolean) => request<{ ok: true }>('POST', `/api/follows/requests/${encodeURIComponent(username)}/${accept ? 'accept' : 'decline'}`),
  removeFollower: (username: string) => request<{ ok: true }>('DELETE', `/api/followers/${encodeURIComponent(username)}`),
  setPrivacy: (isPrivate: boolean) => request<{ isPrivate: boolean }>('PUT', '/api/privacy', { isPrivate }),
  /** `image` is already resized on the device (see avatar.ts). */
  uploadAvatar: (image: Blob) => request<{ avatarUrl: string }>('PUT', '/api/profile/avatar', undefined, image),
  removeAvatar: () => request<{ avatarUrl: null }>('DELETE', '/api/profile/avatar'),
  sessions: () => request<{ sessions: SessionItem[] }>('GET', '/api/sessions'),
  endSession: (id: number | 'others') => request<{ ok: true }>('DELETE', `/api/sessions/${id}`),
  deletionInfo: () => request<{ enabled: boolean; posts: number; videos: number }>('GET', '/api/account/deletion'),
  deleteAccount: (password: string, confirmUsername: string) => request<{ deleted: true }>('POST', '/api/account/delete', { password, confirmUsername }),
  /** A legal draft as Markdown text, or null when the file is not published (the Worker answers unknown paths with the app page). */
  legal: async (doc: LegalDoc): Promise<string | null> => {
    let res: Response;
    try { res = await fetch(`/legal/${doc}.md`, { credentials: 'same-origin' }); } catch { throw new ApiError(0, 'network'); }
    if (!res.ok) return null;
    const text = await res.text();
    return /^\s*<(!doctype|html)/i.test(text) || !text.trim() ? null : text;
  },
  reel: () => request<{ reel: MyReel | null }>('GET', '/api/reel'),
  reelVideos: () => request<{ videos: ReelVideo[] }>('GET', '/api/reel/videos'),
  reelAddVideos: (videoIds: string[]) => request<{ reel: MyReel }>('POST', '/api/reel/sources', { videoIds }),
  reelUploadStart: (filename: string, size: number, contentType: string) => request<{ id: string; partSize: number; parts: number }>('POST', '/api/reel/sources/upload', { filename, size, contentType }),
  reelUploadState: (id: string) => request<{ status: string; uploadedParts: number[] }>('GET', `/api/reel/sources/${id}/upload`),
  reelUploadComplete: (id: string) => request<{ status: string }>('POST', `/api/reel/sources/${id}/complete`),
  reelRemoveSource: (id: string) => request<{ reel: MyReel }>('DELETE', `/api/reel/sources/${id}`),
  /** Saves the edit and starts a render. `auto`: let the app choose the excerpts again. */
  reelRender: (b: { auto?: boolean; segments?: { sourceId: string; start: number; end: number }[]; mute?: boolean }) => request<{ reel: MyReel }>('POST', '/api/reel/render', b),
  reelRetry: () => request<{ reel: MyReel }>('POST', '/api/reel/retry'),
  /** Publishes the render the owner has just watched (its token), with their confirmation that they may share the footage. */
  reelPublish: (token: string) => request<{ reel: MyReel }>('POST', '/api/reel/publish', { confirmRights: true, token }),
  reelUnpublish: () => request<{ reel: MyReel }>('POST', '/api/reel/unpublish'),
  reelDiscardDraft: () => request<{ reel: MyReel }>('DELETE', '/api/reel/draft'),
  venues: (q = '', city = '', joined = false) => request<{ venues: VenueListItem[]; cities: { city: string; n: number }[]; suggested: Court[]; isAdmin: boolean }>('GET', `/api/venues?${new URLSearchParams({ q, city, ...(joined ? { joined: '1' } : {}) })}`),
  venue: (id: string) => request<{ venue: Venue & { community: VenueCommunity } }>('GET', `/api/venues/${id}`),
  venueJoin: (id: string) => request<{ conversationId: string; joined: true }>('POST', `/api/venues/${id}/join`),
  venueLeave: (id: string) => request<{ joined: false }>('POST', `/api/venues/${id}/leave`),
  venueMute: (id: string, muted: boolean) => request<{ muted: boolean }>('POST', `/api/venues/${id}/mute`, { muted }),
  venueReport: (id: string, field: VenueReportField, note?: string) => request<{ ok: true }>('POST', `/api/venues/${id}/report`, { field, note }),
  venueSuggest: (name: string, city?: string, note?: string) => request<{ venue: Court & { status: string }; existing?: boolean }>('POST', '/api/venues/suggest', { name, city, note }),
  adminVenues: () => request<VenueAdmin>('GET', '/api/admin/venues'),
  adminVenue: (id: string) => request<{ venue: Venue & { status: string; source: string; raw: { address: string | null; phone: string | null; website: string | null; bookingUrl: string | null; bookingAppUrl: string | null; lat: number | null; lng: number | null; aliases: string[] } } }>('GET', `/api/admin/venues/${id}`),
  adminVenueCreate: (b: VenueIn & { name: string }) => request<{ id: string }>('POST', '/api/admin/venues', b),
  adminVenuePatch: (id: string, b: VenueIn) => request<{ ok: true }>('PATCH', `/api/admin/venues/${id}`, b),
  adminVenueAct: (id: string, act: 'verify' | 'reject' | 'close' | 'reopen' | 'merge' | 'remove-member', body?: { into?: string; username?: string }) => request<{ ok: true; conversationId?: string }>('POST', `/api/admin/venues/${id}/${act}`, body ?? {}),
  adminVenueReport: (id: string, act: 'resolve' | 'dismiss') => request<{ ok: true }>('POST', `/api/admin/venue-reports/${id}/${act}`),
  adminSyncSet: (b: { intervalDays?: 7 | 14 | 30; osm?: boolean; google?: boolean }) => request<{ sync: VenueSync }>('PUT', '/api/admin/venues/sync', b),
  adminSyncRun: (provider: 'osm' | 'google') => request<{ started: Record<string, string>; sync: VenueSync }>('POST', '/api/admin/venues/sync/run', { provider }),
  adminDeleteMessage: (id: number) => request<{ ok: true }>('DELETE', `/api/admin/messages/${id}`),
  gameCreate: (conv: string, g: GameIn) => request<{ game: Game }>('POST', `/api/chat/${conv}/games`, g),
  gameEdit: (id: string, g: GameIn) => request<{ game: Game }>('PATCH', `/api/games/${id}`, g),
  gameAct: (id: string, act: 'join' | 'leave' | 'cancel') => request<{ game: Game }>('POST', `/api/games/${id}/${act}`),
  feed: (cursor: string | null, user?: string) => request<{ posts: Post[]; next: string | null }>('GET', `/api/feed?${cursor ? `cursor=${cursor}&` : ''}${user ? `user=${encodeURIComponent(user)}` : ''}`),
  myPosts: () => request<{ posts: Post[] }>('GET', '/api/posts/mine'),
  post: (id: string) => request<{ post: Post }>('GET', `/api/posts/${id}`),
  createPost: (b: Record<string, unknown>) => request<{ id: string; partSize?: number; parts?: number }>('POST', '/api/posts', b),
  completePost: (id: string) => request<{ status: string }>('POST', `/api/posts/${id}/complete`),
  patchPost: (id: string, b: { caption?: string; courtId?: string | null }) => request<{ post: Post }>('PATCH', `/api/posts/${id}`, b),
  publishPost: (id: string) => request<{ status: string }>('POST', `/api/posts/${id}/publish`, { confirmRights: true }),
  unpublishPost: (id: string) => request<{ status: string }>('POST', `/api/posts/${id}/unpublish`),
  retryPost: (id: string) => request<{ status: string }>('POST', `/api/posts/${id}/retry`),
  deletePost: (id: string) => request<{ ok: true }>('DELETE', `/api/posts/${id}`),
  like: (id: string, on: boolean) => request<{ liked: boolean; likes: number }>(on ? 'PUT' : 'DELETE', `/api/posts/${id}/like`),
  comments: (id: string, after: number) => request<{ comments: Comment[]; next: number | null }>('GET', `/api/posts/${id}/comments?after=${after}`),
  addComment: (id: string, b: { body: string; parentId: string | null; kind: 'comment' | 'feedback'; atS: number | null }) => request<{ id: string }>('POST', `/api/posts/${id}/comments`, b),
  deleteComment: (id: string) => request<{ ok: true }>('DELETE', `/api/comments/${id}`),
  flag: (targetType: 'post' | 'comment' | 'listing', targetId: string, reason: string, note?: string) => request<{ ok: true }>('POST', '/api/flags', { targetType, targetId, reason, note: note || undefined }),
  who: () => request<Who>('GET', '/api/me'),
  register: (b: { email: string; password: string; fullName: string; age: number; gender: string; hand: string }) => request<Who>('POST', '/api/auth/register', b),
  login: (b: { email: string; password: string; claim: boolean }) => request<Who & { claimed: number }>('POST', '/api/auth/login', b),
  logout: () => request<{ ok: true }>('POST', '/api/auth/logout'),
  verifyCode: (code: string) => request<Who>('POST', '/api/auth/code', { code }),
  resendCode: () => request<Who>('POST', '/api/auth/code/resend'),
  cancelEmailChange: () => request<{ ok: true }>('POST', '/api/auth/email/cancel'),
  recover: (email: string) => request<{ ok: true }>('POST', '/api/auth/recover', { email }),
  resetPassword: (token: string, password: string) => request<{ ok: true }>('POST', '/api/auth/reset', { token, password }),
  setEmail: (email: string, password?: string) => request<Who>('POST', '/api/auth/email', { email, password }),
  changePassword: (current: string, next: string) => request<{ ok: true }>('POST', '/api/auth/password', { current, next }),
  saveProfile: (b: Record<string, unknown>) => request<Me>('PUT', '/api/profile', b),
  publicProfile: (username: string) => request<PublicProfile>('GET', `/api/users/${encodeURIComponent(username)}`),
  courts: (q: string) => request<{ courts: Court[] }>('GET', `/api/courts?q=${encodeURIComponent(q)}`),
  suggestCourt: (name: string, city?: string) => request<{ court: Court }>('POST', '/api/courts/suggest', { name, city }),
  saveLevel: (answers: Record<string, number>) => request<{ level: Level }>('POST', '/api/level', { answers }),
  shares: (id: string) => request<{ shares: ShareItem[] }>('GET', `/api/videos/${id}/shares`),
  createShare: (id: string) => request<{ id: string; token: string; url: string; expiresAt: number }>('POST', `/api/videos/${id}/shares`),
  revokeShare: (id: string, shareId: string) => request<{ ok: true }>('DELETE', `/api/videos/${id}/shares/${shareId}`),
  invite: async (token: string) => (await ensureSession(), request<{ ownerName: string | null; duration: number | null; createdAt: number; own: boolean; acceptedVideoId: string | null }>('GET', `/api/shares/${token}`)),
  acceptInvite: (token: string) => request<{ videoId: string }>('POST', `/api/shares/${token}/accept`),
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
});

export const api = makeApi(request);
