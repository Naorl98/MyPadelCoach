// App-wide state: the server client, who is signed in, and the interface language.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { DICTS, fill, type Locale, type Strings } from '@/legacy/client/i18n';
import { XDICTS, type XStrings } from '@/legacy/client/strings';
import type { Who } from '@/legacy/client/api';
import { config } from '@/core/config';
import { deviceStore } from '@/core/storage/deviceStore';
import { clearSystemCookies, sessionMode, sessionStore } from '@/core/session/sessionPlatform';
import { ApiError, createClient } from './client';

export { ApiError };
/** The website the app links to. */
export const SERVER = config.websiteUrl;
export const BRAND = config.brand;
export const kv = deviceStore;

export const client = createClient({ base: config.apiBaseUrl, store: sessionStore, mode: sessionMode });
export const api = client.api;
/** An address the server gave (`/api/market/…/photos/front?r=3`) as an image or video source with the session attached. */
export const media = (path: string | null | undefined) => (path ? { uri: client.url(path), headers: client.authHeaders() } : null);

// ---- strings: the website's dictionaries, with the product name of the app ----
const rebrand = <T,>(v: T): T => (typeof v === 'string' ? (v.replace(/RallyAlley|Víbora/g, BRAND) as T) : Array.isArray(v) ? (v.map(rebrand) as T) : v && typeof v === 'object' ? (Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rebrand(x)])) as T) : v);
const T: Record<Locale, Strings> = { he: rebrand(DICTS.he), en: rebrand(DICTS.en) };
const X: Record<Locale, XStrings> = { he: rebrand(XDICTS.he), en: rebrand(XDICTS.en) };
export { fill };
export type { Locale };

export type WhoState = Who | { state: 'loading' } | { state: 'offline' };
interface Ctx {
  who: WhoState;
  /** Ask the server again who is signed in. */
  refresh: () => Promise<void>;
  setWho: (w: Who) => void;
  signOut: () => Promise<void>;
  locale: Locale; rtl: boolean; setLocale: (l: Locale) => void;
  t: Strings; x: XStrings;
}
const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);
/** The signed-in member. Only for screens behind the sign-in guard. */
export const useMe = () => { const w = useApp().who; if (w.state !== 'verified') throw new Error('not signed in'); return w; };

export function AppProvider({ children }: { children: ReactNode }) {
  const [who, setWhoRaw] = useState<WhoState>({ state: 'loading' });
  const [locale, setLoc] = useState<Locale>('he');
  // every change of who is signed in gets a number, so an answer that was asked for before a newer change is dropped
  const turn = useRef(0);
  const settled = useRef(false);
  const setWhoState = useCallback((w: WhoState) => { turn.current++; settled.current = w.state !== 'loading' && w.state !== 'offline'; setWhoRaw(w); }, []);

  const refresh = useCallback(async () => {
    const mine = turn.current;
    try {
      const w = await api.who();
      if (mine !== turn.current) return; // signed in or out meanwhile
      if (w.state === 'none') await client.forget(); // a stored session the server no longer knows
      setWhoState(w);
    } catch {
      // No answer, or a server fault: nothing is known about the session, so nobody is signed out for it.
      // Before the first answer this shows the retry screen; afterwards the screen in use stays.
      if (mine === turn.current && !settled.current) setWhoState({ state: 'offline' });
    }
  }, [setWhoState]);
  useEffect(() => {
    clearSystemCookies();
    void kv.get('vibora.lang').then((l) => { if (l === 'en' || l === 'he') setLoc(l); });
    void refresh();
    return client.onSignedOut(() => setWhoState({ state: 'none', deviceAnalyses: 0, mailAvailable: true }));
  }, [refresh, setWhoState]);

  const value = useMemo<Ctx>(() => ({
    who, refresh,
    setWho: (w) => setWhoState(w),
    signOut: async () => {
      try { await api.logout(); } catch { /* offline: the device still forgets the session */ }
      await client.forget();
      setWhoState({ state: 'none', deviceAnalyses: 0, mailAvailable: true });
    },
    locale, rtl: locale === 'he',
    setLocale: (l) => { setLoc(l); void kv.set('vibora.lang', l); },
    t: T[locale], x: X[locale],
  }), [who, refresh, locale, setWhoState]);
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}

/** A message for a failed request, in the interface language. */
export function errorText(e: unknown, t: Strings, known?: Record<string, string>): string {
  if (e instanceof ApiError) {
    if (known?.[e.code]) return known[e.code];
    if (e.status === 0) return t.errors.network;
  }
  return t.errors.generic;
}
