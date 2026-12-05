// Reports and blocks. One place for them, whichever screen they are made from.
import type { HttpClient } from '@/core/http/HttpClient';
import type { FlagTarget, ReportReason, ReportTarget } from './types';

export class SafetyApi {
  constructor(private readonly http: HttpClient) {}

  /** Reports a post, comment or listing. */
  readonly flag = (targetType: FlagTarget, targetId: string, reason: string, note?: string) =>
    this.http.request<{ ok: true }>('POST', '/api/flags', { targetType, targetId, reason, note: note || undefined });
  /** Reports a chat message or a member. */
  readonly report = (targetType: ReportTarget, targetId: string, reason: ReportReason, note?: string) =>
    this.http.request<{ ok: true }>('POST', '/api/reports', { targetType, targetId, reason, note: note || undefined });
  readonly block = (username: string, on: boolean) =>
    (on ? this.http.request<{ ok: true }>('POST', '/api/blocks', { username }) : this.http.request<{ ok: true }>('DELETE', `/api/blocks/${encodeURIComponent(username)}`));
  readonly blocks = () => this.http.request<{ blocked: { username: string; name: string }[] }>('GET', '/api/blocks');
}
