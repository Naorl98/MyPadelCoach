// Every request the app makes to its server goes through one HttpClient. The server authenticates with an
// HttpOnly session cookie (`mpc_session`). On the phone the app reads that cookie from the sign-in response,
// keeps it in a TokenStore and sends it back itself in a Cookie header ('header' mode). In the browser build the
// browser keeps the cookie ('browser' mode). No React or React Native here: tested in Node.
import { SESSION_COOKIE, sessionFromSetCookie } from '../session/cookie';
import type { TokenStore } from '../session/TokenStore';
import { ApiError } from './ApiError';

export type SessionMode = 'header' | 'browser';

export interface HttpClientOptions {
  /** Origin of the API, e.g. https://api.example.com; '' for the page's own origin (browser build). */
  base: string;
  store: TokenStore;
  mode: SessionMode;
  fetch?: typeof fetch;
}

/** The session a request was sent with, for deciding later whether a 401 is about the session held now. */
export interface Authorization { headers: Record<string, string>; token: string | null }

export class HttpClient {
  private token: string | null = null;
  private loaded: Promise<void> | null = null;
  private readonly signedOut = new Set<() => void>();
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: HttpClientOptions) {
    this.fetchImpl = options.fetch ?? ((input, init) => fetch(input, init));
  }

  /** Loads the stored session once. Every request waits for it. */
  readonly ready = (): Promise<void> =>
    (this.loaded ??= this.options.store.get().then((t) => { this.token = t; }, () => { this.token = null; }));

  readonly hasToken = async (): Promise<boolean> => { await this.ready(); return !!this.token; };

  /** Forget the session on this device without asking the server. */
  readonly forget = (): Promise<void> => this.setToken(null);

  /** Called when the server no longer accepts the session. Returns the function that stops listening. */
  readonly onSignedOut = (handler: () => void): (() => void) => {
    this.signedOut.add(handler);
    return () => { this.signedOut.delete(handler); };
  };

  /** Absolute address of an API path. Absolute addresses (signed media URLs) are returned as they are. */
  readonly url = (path: string): string => (/^https?:/.test(path) ? path : this.options.base + path);

  /** Headers that carry the session, for requests the app does not send through fetch (media, uploads). Empty in the browser build. */
  readonly authHeaders = (): Record<string, string> =>
    (this.options.mode === 'header' && this.token ? { Cookie: `${SESSION_COOKIE}=${encodeURIComponent(this.token)}` } : {});

  /** The session headers once the stored session is loaded, and the session they carry. */
  readonly authorize = async (): Promise<Authorization> => {
    await this.ready();
    return { headers: this.authHeaders(), token: this.token };
  };

  /**
   * A request sent with `sent` was refused with 401 sign_in_required. The session ends only if it is still the one
   * held now: a late answer to a request sent before signing in says nothing about the new session.
   */
  readonly rejected = async (sent: string | null): Promise<void> => {
    if (this.options.mode === 'browser' || this.token === sent) {
      await this.setToken(null);
      for (const h of [...this.signedOut]) h();
    }
  };

  /** A raw request with the session attached (bytes, text files). */
  readonly send = async (method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<Response> =>
    (await this.sendWith(method, path, headers, body)).res;

  /** A JSON request. Resolves with the parsed answer; rejects with ApiError. `raw` sends a Blob as the body instead of JSON. */
  readonly request = async <T,>(method: string, path: string, body?: unknown, raw?: Blob): Promise<T> => {
    const headers: Record<string, string> = raw ? { 'content-type': raw.type || 'image/jpeg' } : body === undefined ? {} : { 'content-type': 'application/json' };
    const { res, sent } = await this.sendWith(method, path, headers, raw ?? (body === undefined ? undefined : JSON.stringify(body)));
    const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (res.status === 401 && data.error === 'sign_in_required') await this.rejected(sent);
    if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message, data);
    return data as T;
  };

  private async setToken(t: string | null): Promise<void> {
    this.token = t;
    await this.options.store.set(t).catch(() => undefined);
  }

  /** The request, and the session it was sent with. */
  private async sendWith(method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<{ res: Response; sent: string | null }> {
    await this.ready();
    const sent = this.token;
    const header = this.options.mode === 'header';
    let res: Response;
    try {
      // 'omit' in header mode: the stored session is the only credential. With 'include' the cookie jar of iOS
      // adds the same cookie and React Native joins the two with a comma ("mpc_session=a,mpc_session=a"), which
      // the server reads as one unknown session: the first request after signing in answered 401.
      res = await this.fetchImpl(this.url(path), { method, headers: { ...this.authHeaders(), ...headers }, body: (body ?? undefined) as BodyInit | undefined, credentials: header ? 'omit' : 'same-origin' });
    } catch {
      throw new ApiError(0, 'network');
    }
    if (header) {
      const next = sessionFromSetCookie(res.headers.get('set-cookie'));
      // a new session always counts; "session cleared" only when it is about the session held now
      if (next) await this.setToken(next);
      else if (next === '' && this.token === sent) await this.setToken(null);
    }
    return { res, sent };
  }
}
