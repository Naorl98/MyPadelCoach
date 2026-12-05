// Browser build: the browser keeps the session cookie and sends it on same-origin requests. The phone uses sessionPlatform.ts.
import { NoToken, type TokenStore } from './TokenStore';

export const sessionMode = 'browser' as const;
export const sessionStore: TokenStore = new NoToken();

export function clearSystemCookies(): void { /* the browser's cookies are the session */ }
