// The server sets the session as an HttpOnly cookie. The phone app reads it from the sign-in response and sends
// it back itself (see HttpClient); the browser build leaves it to the browser.

export const SESSION_COOKIE = 'mpc_session';

/** The session value from a Set-Cookie header: a string, '' when the server cleared it, undefined when absent. */
export function sessionFromSetCookie(header: string | null | undefined): string | undefined {
  if (!header) return undefined;
  const m = new RegExp(`(?:^|[,;\\s])${SESSION_COOKIE}=([^;,]*)`).exec(header);
  if (!m) return undefined;
  try { return decodeURIComponent(m[1]); } catch { return m[1]; }
}
