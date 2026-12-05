// App-wide state: who is signed in, plus the language from core/i18n. Screens read both through useApp().
// The other exports are the core services under the names screens already use; they move to direct core
// imports when screens move into features (phase 4), and this file then shrinks to the signed-in state.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Who } from '@/legacy/client/api';
import { ApiError } from '@/core/http/ApiError';
import { I18nProvider, useI18n, type I18n } from '@/core/i18n';
import { api, config, deviceStore, http } from '@/core/services';
import { clearSystemCookies } from '@/core/session/sessionPlatform';

export { ApiError, api };
export { errorText, fill, type Locale } from '@/core/i18n';
/** The website the app links to. */
export const SERVER = config.websiteUrl;
export const BRAND = config.brand;
export const kv = deviceStore;
export const client = http;
/** An address the server gave (`/api/market/…/photos/front?r=3`) as an image or video source with the session attached. */
export const media = (path: string | null | undefined) => (path ? { uri: http.url(path), headers: http.authHeaders() } : null);

export type WhoState = Who | { state: 'loading' } | { state: 'offline' };
interface Session {
  who: WhoState;
  /** Ask the server again who is signed in. */
  refresh: () => Promise<void>;
  setWho: (w: Who) => void;
  signOut: () => Promise<void>;
}
type Ctx = Session & I18n;

const SessionCtx = createContext<Session>(null as unknown as Session);
export const useApp = (): Ctx => {
  const session = useContext(SessionCtx);
  const i18n = useI18n();
  return useMemo(() => ({ ...session, ...i18n }), [session, i18n]);
};
/** The signed-in member. Only for screens behind the sign-in guard. */
export const useMe = () => { const w = useContext(SessionCtx).who; if (w.state !== 'verified') throw new Error('not signed in'); return w; };

function SessionProvider({ children }: { children: ReactNode }) {
  const [who, setWhoRaw] = useState<WhoState>({ state: 'loading' });
  // every change of who is signed in gets a number, so an answer that was asked for before a newer change is dropped
  const turn = useRef(0);
  const settled = useRef(false);
  const setWhoState = useCallback((w: WhoState) => { turn.current++; settled.current = w.state !== 'loading' && w.state !== 'offline'; setWhoRaw(w); }, []);

  const refresh = useCallback(async () => {
    const mine = turn.current;
    try {
      const w = await api.who();
      if (mine !== turn.current) return; // signed in or out meanwhile
      if (w.state === 'none') await http.forget(); // a stored session the server no longer knows
      setWhoState(w);
    } catch {
      // No answer, or a server fault: nothing is known about the session, so nobody is signed out for it.
      // Before the first answer this shows the retry screen; afterwards the screen in use stays.
      if (mine === turn.current && !settled.current) setWhoState({ state: 'offline' });
    }
  }, [setWhoState]);
  useEffect(() => {
    clearSystemCookies();
    void refresh();
    return http.onSignedOut(() => setWhoState({ state: 'none', deviceAnalyses: 0, mailAvailable: true }));
  }, [refresh, setWhoState]);

  const value = useMemo<Session>(() => ({
    who, refresh,
    setWho: (w) => setWhoState(w),
    signOut: async () => {
      try { await api.logout(); } catch { /* offline: the device still forgets the session */ }
      await http.forget();
      setWhoState({ state: 'none', deviceAnalyses: 0, mailAvailable: true });
    },
  }), [who, refresh, setWhoState]);
  return <SessionCtx.Provider value={value}>{children}</SessionCtx.Provider>;
}

export function AppProvider({ children }: { children: ReactNode }) {
  return (
    <I18nProvider store={deviceStore}>
      <SessionProvider>{children}</SessionProvider>
    </I18nProvider>
  );
}
