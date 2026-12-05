// The interface language: Hebrew by default, English on request, remembered on the device. Changing it switches
// the text and the reading direction at once, without a restart (direction is applied by ui/kit, not the system).
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { KeyValueStore } from '../storage/KeyValueStore';
import { DEFAULT_LOCALE, dictionary, isLocale, isRtl, type Locale, type Strings, type XStrings } from './dictionaries';

export const LOCALE_KEY = 'vibora.lang';

export interface I18n {
  locale: Locale;
  rtl: boolean;
  setLocale: (l: Locale) => void;
  t: Strings;
  x: XStrings;
}

const I18nContext = createContext<I18n | null>(null);

export function useI18n(): I18n {
  const v = useContext(I18nContext);
  if (!v) throw new Error('useI18n outside I18nProvider');
  return v;
}

export function I18nProvider({ store, children }: { store: KeyValueStore; children: ReactNode }) {
  const [locale, setLoc] = useState<Locale>(DEFAULT_LOCALE);
  useEffect(() => {
    let live = true;
    void store.get(LOCALE_KEY).then((l) => { if (live && isLocale(l)) setLoc(l); });
    return () => { live = false; };
  }, [store]);
  const value = useMemo<I18n>(() => ({
    locale,
    rtl: isRtl(locale),
    setLocale: (l) => { setLoc(l); void store.set(LOCALE_KEY, l); },
    ...dictionary(locale),
  }), [locale, store]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
