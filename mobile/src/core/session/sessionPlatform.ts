// Phone: the app keeps the session token in the keychain and sends it itself, in a Cookie header.
// The browser build uses sessionPlatform.web.ts.
import { Networking } from 'react-native';
import { deviceStore } from '../storage/deviceStore';
import { StoredToken, type TokenStore } from './TokenStore';

export const sessionMode = 'header' as const;
export const sessionStore: TokenStore = new StoredToken(deviceStore, 'vibora.session');

/**
 * An early build let iOS keep a copy of the session cookie in the system cookie jar, which React Native then sent
 * next to the app's own header. The app does not use the jar, so it is emptied at start.
 */
export function clearSystemCookies(): void {
  try { Networking.clearCookies(() => undefined); } catch { /* not available: nothing to clear */ }
}
