// How the native app talks to the existing Worker. The website authenticates with an HttpOnly session cookie
// (`mpc_session`). The server is unchanged: the app reads that cookie from the sign-in response, keeps its
// value in the secure storage of the platform, and sends it back in a Cookie header. Nothing here uses React
// or React Native, so the same code is exercised by the Node tests against the real server.
import { ApiError, makeApi, type Requester } from '../../../web/src/client/api';

export { ApiError };
export const COOKIE = 'mpc_session';

export interface TokenStore { get(): Promise<string | null>; set(token: string | null): Promise<void> }
export interface ClientOptions {
  /** e.g. https://my-padel-coach.naorlad98.workers.dev ; '' for a same-origin browser preview */
  base: string;
  store: TokenStore;
  /** 'header': send the stored session in a Cookie header (native, Node). 'browser': the cookie jar of the browser (web preview). */
  mode: 'header' | 'browser';
  fetch?: typeof fetch;
}

/** The session value from a Set-Cookie header: a string, '' when the server cleared it, undefined when absent. */
export function sessionFromSetCookie(header: string | null | undefined): string | undefined {
  if (!header) return undefined;
  const m = new RegExp(`(?:^|[,;\\s])${COOKIE}=([^;,]*)`).exec(header);
  if (!m) return undefined;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}

export function createClient(o: ClientOptions) {
  const f = o.fetch ?? fetch;
  let token: string | null = null;
  let loaded: Promise<void> | null = null;
  const signedOut = new Set<() => void>();
  const load = () => (loaded ??= o.store.get().then((t) => { token = t; }, () => { token = null; }));
  const setToken = async (t: string | null) => { token = t; await o.store.set(t).catch(() => undefined); };

  const authHeaders = (): Record<string, string> => (o.mode === 'header' && token ? { Cookie: `${COOKIE}=${encodeURIComponent(token)}` } : {});
  const url = (path: string) => (/^https?:/.test(path) ? path : o.base + path);

  async function send(method: string, path: string, headers: Record<string, string>, body?: unknown): Promise<Response> {
    await load();
    let res: Response;
    try {
      // 'include' also lets the cookie jar of the platform carry the session where it keeps one
      res = await f(url(path), { method, headers: { ...authHeaders(), ...headers }, body: (body ?? undefined) as BodyInit | undefined, credentials: o.mode === 'header' ? 'include' : 'same-origin' });
    } catch {
      throw new ApiError(0, 'network');
    }
    if (o.mode === 'header') {
      const next = sessionFromSetCookie(res.headers.get('set-cookie'));
      if (next !== undefined) await setToken(next || null);
    }
    return res;
  }

  const request: Requester = async <T,>(method: string, path: string, body?: unknown, raw?: Blob): Promise<T> => {
    const headers: Record<string, string> = raw ? { 'content-type': raw.type || 'image/jpeg' } : body === undefined ? {} : { 'content-type': 'application/json' };
    const res = await send(method, path, headers, raw ?? (body === undefined ? undefined : JSON.stringify(body)));
    const data = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
    if (res.status === 401 && data.error === 'sign_in_required') { await setToken(null); for (const h of [...signedOut]) h(); }
    if (!res.ok) throw new ApiError(res.status, data.error ?? 'error', data.message, data);
    return data as T;
  };

  return {
    api: makeApi(request),
    request,
    /** A raw request with the session attached (uploads of bytes, text files). */
    send,
    url,
    /** Headers for protected media (images, video, downloads). Empty in the browser preview. */
    authHeaders,
    ready: load,
    hasToken: async () => (await load(), !!token),
    /** Forget the session on this device without asking the server. */
    forget: () => setToken(null),
    onSignedOut: (h: () => void) => { signedOut.add(h); return () => { signedOut.delete(h); }; },
  };
}
export type Client = ReturnType<typeof createClient>;
