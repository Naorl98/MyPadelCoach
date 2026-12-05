// Registration, the e-mail code, signing in and out, password recovery, and the account's address, password,
// devices and deletion.
import type { HttpClient } from '@/core/http/HttpClient';
import type { SessionItem, Who } from './types';

export class AuthApi {
  constructor(private readonly http: HttpClient) {}

  readonly who = () => this.http.request<Who>('GET', '/api/me');
  readonly register = (b: { email: string; password: string; fullName: string; age: number; gender: string; hand: string }) => this.http.request<Who>('POST', '/api/auth/register', b);
  readonly login = (b: { email: string; password: string; claim: boolean }) => this.http.request<Who & { claimed: number }>('POST', '/api/auth/login', b);
  readonly logout = () => this.http.request<{ ok: true }>('POST', '/api/auth/logout');
  readonly verifyCode = (code: string) => this.http.request<Who>('POST', '/api/auth/code', { code });
  readonly resendCode = () => this.http.request<Who>('POST', '/api/auth/code/resend');
  readonly recover = (email: string) => this.http.request<{ ok: true }>('POST', '/api/auth/recover', { email });
  readonly changePassword = (current: string, next: string) => this.http.request<{ ok: true }>('POST', '/api/auth/password', { current, next });
  readonly sessions = () => this.http.request<{ sessions: SessionItem[] }>('GET', '/api/sessions');
  readonly endSession = (id: number | 'others') => this.http.request<{ ok: true }>('DELETE', `/api/sessions/${id}`);

  // Not offered in the app yet (the website has them); kept for in-app password reset, e-mail change and account deletion.
  readonly resetPassword = (token: string, password: string) => this.http.request<{ ok: true }>('POST', '/api/auth/reset', { token, password });
  readonly setEmail = (email: string, password?: string) => this.http.request<Who>('POST', '/api/auth/email', { email, password });
  readonly cancelEmailChange = () => this.http.request<{ ok: true }>('POST', '/api/auth/email/cancel');
  readonly deletionInfo = () => this.http.request<{ enabled: boolean; posts: number; videos: number }>('GET', '/api/account/deletion');
  readonly deleteAccount = (password: string, confirmUsername: string) => this.http.request<{ deleted: true }>('POST', '/api/account/delete', { password, confirmUsername });
}
