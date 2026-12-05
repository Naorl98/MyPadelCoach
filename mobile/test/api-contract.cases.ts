// Every server call the app makes, with sample arguments. test/api-contract.test.ts sends each one through its
// feature API and checks the HTTP method, path and body against test/api-contract.json, which was recorded from
// the single API object these classes replaced (phase 3). A change to the server contract shows up here.
import type { HttpClient } from '../src/core/http/HttpClient';
import type { UploadService } from '../src/core/upload/UploadService';
import { AuthApi } from '../src/features/auth/AuthApi';
import { ChatApi } from '../src/features/chat/ChatApi';
import { CoachApi } from '../src/features/coach/CoachApi';
import { FeedApi } from '../src/features/feed/FeedApi';
import { MarketApi } from '../src/features/market/MarketApi';
import { ProfileApi } from '../src/features/profile/ProfileApi';
import { ReelsApi } from '../src/features/reels/ReelsApi';
import { SafetyApi } from '../src/features/safety/SafetyApi';
import { VenuesApi } from '../src/features/venues/VenuesApi';

export interface Call { method: string; path: string; body?: unknown }

/** An HttpClient and UploadService that only record what would be sent. */
export function recorder() {
  const calls: Call[] = [];
  const http = {
    request: async (method: string, path: string, body?: unknown) => { calls.push(body === undefined ? { method, path } : { method, path, body }); return {}; },
  } as unknown as HttpClient;
  const uploads = {
    putFile: async (path: string) => { calls.push({ method: 'PUT', path }); return {}; },
    putParts: async (base: string) => { calls.push({ method: 'PUT', path: `${base}/parts/*` }); },
  } as unknown as UploadService;
  return { calls, http, uploads };
}

export const apis = (http: HttpClient, uploads: UploadService) => ({
  auth: new AuthApi(http), chat: new ChatApi(http), coach: new CoachApi(http), feed: new FeedApi(http, uploads), market: new MarketApi(http, uploads),
  profile: new ProfileApi(http, uploads), reels: new ReelsApi(http), safety: new SafetyApi(http), venues: new VenuesApi(http),
});
type Apis = ReturnType<typeof apis>;

/** feature, method, sample arguments */
export const CASES: [keyof Apis, string, unknown[]][] = [
  ['auth', 'who', []],
  ['auth', 'register', [{ email: 'a@b.c', password: 'secret12', fullName: 'Dana Levi', age: 30, gender: 'f', hand: 'right' }]],
  ['auth', 'login', [{ email: 'a@b.c', password: 'secret12', claim: false }]],
  ['auth', 'logout', []],
  ['auth', 'verifyCode', ['123456']],
  ['auth', 'resendCode', []],
  ['auth', 'recover', ['a@b.c']],
  ['auth', 'changePassword', ['old-pass', 'new-pass']],
  ['auth', 'sessions', []],
  ['auth', 'endSession', [7]],
  ['auth', 'endSession', ['others']],
  ['auth', 'resetPassword', ['tok', 'new-pass']],
  ['auth', 'setEmail', ['new@b.c', 'pass']],
  ['auth', 'cancelEmailChange', []],
  ['auth', 'deletionInfo', []],
  ['auth', 'deleteAccount', ['pass', 'dana']],

  ['profile', 'saveProfile', [{ city: 'Haifa' }]],
  ['profile', 'publicProfile', ['dana levi']],
  ['profile', 'follow', ['dana', true]],
  ['profile', 'follow', ['dana', false]],
  ['profile', 'userList', ['dana', 'followers']],
  ['profile', 'followRequests', []],
  ['profile', 'answerFollowRequest', ['dana', true]],
  ['profile', 'answerFollowRequest', ['dana', false]],
  ['profile', 'removeFollower', ['dana']],
  ['profile', 'setPrivacy', [true]],
  ['profile', 'removeAvatar', []],
  ['profile', 'saveLevel', [{ q1: 3 }]],

  ['feed', 'feed', [null]],
  ['feed', 'feed', ['c1', 'dana levi']],
  ['feed', 'myPosts', []],
  ['feed', 'post', ['p1']],
  ['feed', 'createPost', [{ origin: 'upload', filename: 'a.mp4', size: 10, start: 1, end: 5 }]],
  ['feed', 'completePost', ['p1']],
  ['feed', 'patchPost', ['p1', { caption: 'hi', courtId: null }]],
  ['feed', 'publishPost', ['p1']],
  ['feed', 'unpublishPost', ['p1']],
  ['feed', 'retryPost', ['p1']],
  ['feed', 'deletePost', ['p1']],
  ['feed', 'like', ['p1', true]],
  ['feed', 'like', ['p1', false]],
  ['feed', 'comments', ['p1', 0]],
  ['feed', 'addComment', ['p1', { body: 'nice', parentId: null, kind: 'feedback', atS: 3.5 }]],
  ['feed', 'deleteComment', ['c1']],

  ['safety', 'flag', ['post', 'p1', 'spam']],
  ['safety', 'flag', ['listing', 'l1', 'other', 'note']],
  ['safety', 'report', ['user', 'dana', 'abuse', '']],
  ['safety', 'block', ['dana levi', true]],
  ['safety', 'block', ['dana levi', false]],
  ['safety', 'blocks', []],

  ['chat', 'unread', []],
  ['chat', 'chats', []],
  ['chat', 'chat', ['c1']],
  ['chat', 'chatDirect', ['dana', 'hi', undefined, 'l1']],
  ['chat', 'chatGroup', ['Friday', ['dana', 'omer']]],
  ['chat', 'chatMessages', ['c1', '?before=10']],
  ['chat', 'chatSend', ['c1', { body: 'hi' }]],
  ['chat', 'chatRead', ['c1', 42]],
  ['chat', 'chatAnswer', ['c1', true]],
  ['chat', 'chatAnswer', ['c1', false]],
  ['chat', 'chatLeave', ['c1']],
  ['chat', 'chatRename', ['c1', 'New name']],
  ['chat', 'chatInvite', ['c1', ['omer']]],
  ['chat', 'chatRemove', ['c1', 'omer k']],
  ['chat', 'gameCreate', ['c1', { courtId: 'v1', startsAt: '2026-12-10T18:00', capacity: 4, note: '' }]],
  ['chat', 'gameEdit', ['g1', { startsAt: '2026-12-10T19:00', capacity: 4, note: 'x' }]],
  ['chat', 'gameAct', ['g1', 'join']],

  ['market', 'market', [null, '', '']],
  ['market', 'market', ['c2', 'bullpadel', 'round']],
  ['market', 'marketMine', []],
  ['market', 'listing', ['l1']],
  ['market', 'createListing', [{ brand: 'Nox' }]],
  ['market', 'patchListing', ['l1', { priceIls: 400 }]],
  ['market', 'deleteListingPhoto', ['l1', 'front']],
  ['market', 'listingAct', ['l1', 'publish']],
  ['market', 'deleteListing', ['l1']],

  ['venues', 'venues', []],
  ['venues', 'venues', ['tel', 'Tel Aviv', true]],
  ['venues', 'venue', ['v1']],
  ['venues', 'venueJoin', ['v1']],
  ['venues', 'venueLeave', ['v1']],
  ['venues', 'venueMute', ['v1', true]],
  ['venues', 'venueReport', ['v1', 'phone', 'wrong number']],
  ['venues', 'venueSuggest', ['New Club', 'Haifa', 'near the port']],
  ['venues', 'courts', ['רמת גן']],
  ['venues', 'suggestCourt', ['New Club', 'Haifa']],

  ['reels', 'reel', []],
  ['reels', 'reelVideos', []],
  ['reels', 'reelAddVideos', [['v1', 'v2']]],
  ['reels', 'reelUploadStart', ['a.mp4', 100, 'video/mp4']],
  ['reels', 'reelUploadComplete', ['s1']],
  ['reels', 'reelRemoveSource', ['s1']],
  ['reels', 'reelRender', [{ auto: true, mute: false }]],
  ['reels', 'reelRetry', []],
  ['reels', 'reelPublish', ['tok']],
  ['reels', 'reelUnpublish', []],
  ['reels', 'reelDiscardDraft', []],

  ['coach', 'health', []],
  ['coach', 'listVideos', []],
  ['coach', 'createVideo', [{ filename: 'm.mp4', size: 100, contentType: 'video/mp4', mode: 'open', focus: ['positioning'], level: 'beginner' }]],
  ['coach', 'uploadState', ['v_1']],
  ['coach', 'completeUpload', ['v_1']],
  ['coach', 'video', ['v_1']],
  ['coach', 'selection', ['v_1']],
  ['coach', 'mediaUrls', ['v_1', ['playback.mp4', 'kf/1.jpg']]],
  ['coach', 'setIdentity', ['v_1', { me: [1], partner: [2], opp1: [], opp2: [] }]],
  ['coach', 'setPoints', ['v_1', [{ start: 1, end: 5, confirmed: true }]]],
  ['coach', 'rerunPoint', ['v_1', 'pt1']],
  ['coach', 'calibration', ['v_1']],
  ['coach', 'retry', ['v_1']],
  ['coach', 'cancel', ['v_1']],
  ['coach', 'remove', ['v_1']],
  ['coach', 'shares', ['v_1']],
  ['coach', 'createShare', ['v_1']],
  ['coach', 'revokeShare', ['v_1', 's1']],
  ['coach', 'invite', ['tok']],
  ['coach', 'acceptInvite', ['tok']],
];

/** Calls that now go through the uploader with a file on the device: what they send instead of the old Blob body. */
export const UPLOAD_CASES: [keyof Apis, string, unknown[], Call][] = [
  ['profile', 'uploadAvatar', ['file:///a.jpg'], { method: 'PUT', path: '/api/profile/avatar' }],
  ['market', 'putListingPhoto', ['l1', 'front', 'file:///a.jpg'], { method: 'PUT', path: '/api/market/l1/photos/front' }],
  ['feed', 'uploadPostFile', ['p1', { uri: 'file:///a.mp4', size: 10 }, 16, () => undefined], { method: 'PUT', path: '/api/posts/p1/parts/*' }],
];
