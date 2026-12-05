// Conversations, messages, members, and match proposals inside conversations.
import type { HttpClient } from '@/core/http/HttpClient';
import type { ConvInfo, ConvItem, Game, GameIn, MsgPage } from './types';

export class ChatApi {
  constructor(private readonly http: HttpClient) {}

  readonly unread = () => this.http.request<{ unread: number; requests: number }>('GET', '/api/chat/unread');
  readonly chats = () => this.http.request<{ conversations: ConvItem[] }>('GET', '/api/chat');
  readonly chat = (id: string) => this.http.request<ConvInfo>('GET', `/api/chat/${id}`);
  readonly chatDirect = (username: string, body?: string, postId?: string, listingId?: string) =>
    this.http.request<{ id: string }>('POST', '/api/chat/direct', { username, body, postId, listingId });
  readonly chatGroup = (title: string, usernames: string[]) => this.http.request<{ id: string; skipped: string[] }>('POST', '/api/chat/groups', { title, usernames });
  /** `q`: the query string, from the caller (`?before=…`, or empty for the newest page). */
  readonly chatMessages = (id: string, q: string) => this.http.request<MsgPage>('GET', `/api/chat/${id}/messages${q}`);
  readonly chatSend = (id: string, b: { body?: string; postId?: string }) => this.http.request<{ id: number }>('POST', `/api/chat/${id}/messages`, b);
  readonly chatRead = (id: string, upTo: number) => this.http.request<{ ok: true }>('POST', `/api/chat/${id}/read`, { upTo });
  readonly chatAnswer = (id: string, accept: boolean) => this.http.request<{ state: string }>('POST', `/api/chat/${id}/${accept ? 'accept' : 'decline'}`);
  readonly chatLeave = (id: string) => this.http.request<{ state: string }>('POST', `/api/chat/${id}/leave`);
  readonly chatRename = (id: string, title: string) => this.http.request<{ title: string }>('PATCH', `/api/chat/${id}`, { title });
  readonly chatInvite = (id: string, usernames: string[]) => this.http.request<{ skipped: string[] }>('POST', `/api/chat/${id}/members`, { usernames });
  readonly chatRemove = (id: string, username: string) => this.http.request<{ ok: true }>('DELETE', `/api/chat/${id}/members/${encodeURIComponent(username)}`);
  readonly gameCreate = (conv: string, g: GameIn) => this.http.request<{ game: Game }>('POST', `/api/chat/${conv}/games`, g);
  readonly gameEdit = (id: string, g: GameIn) => this.http.request<{ game: Game }>('PATCH', `/api/games/${id}`, g);
  readonly gameAct = (id: string, act: 'join' | 'leave' | 'cancel') => this.http.request<{ game: Game }>('POST', `/api/games/${id}/${act}`);
}
