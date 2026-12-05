// The interface text in Hebrew and English. The dictionaries came from the website, which used older product
// names; the app shows its own name instead. Pure: tested in Node.
import { DICTS, fill, type Locale, type Strings } from '@/legacy/client/i18n';
import { XDICTS, type XStrings } from '@/legacy/client/strings';
import { BRAND } from '../config/config';

export type { Locale, Strings, XStrings };
export { fill };

export const LOCALES: readonly Locale[] = ['he', 'en'];
export const DEFAULT_LOCALE: Locale = 'he';
export const isLocale = (v: unknown): v is Locale => v === 'he' || v === 'en';
/** Hebrew reads right to left. */
export const isRtl = (l: Locale): boolean => l === 'he';

/** Every string in `v` with the older product names replaced by `brand`. */
export function rebrand<T>(v: T, brand: string = BRAND): T {
  if (typeof v === 'string') return v.replace(/RallyAlley|Víbora/g, brand) as T;
  if (Array.isArray(v)) return v.map((x) => rebrand(x, brand)) as T;
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, rebrand(x, brand)])) as T;
  return v;
}

export interface Dictionary { t: Strings; x: XStrings }

const BUILT: Record<Locale, Dictionary> = {
  he: { t: rebrand(DICTS.he), x: rebrand(XDICTS.he) },
  en: { t: rebrand(DICTS.en), x: rebrand(XDICTS.en) },
};

export const dictionary = (l: Locale): Dictionary => BUILT[l];
