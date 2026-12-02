import { createContext, useContext } from 'react';
import type { Me } from './api';
import { ApiError } from './api';
import type { XStrings } from './strings';

export const MeCtx = createContext<{ me: Me | null; reload: () => Promise<Me | null> }>({ me: null, reload: async () => null });
export const useMe = () => useContext(MeCtx);

/** Message for a failed call: a known error code in the given table, else the generic network / error text. */
export function errText(e: unknown, table: Record<string, string>, generic: { network: string; generic: string }): string {
  if (e instanceof ApiError) return e.status === 0 ? generic.network : table[e.code] ?? generic.generic;
  return generic.generic;
}

export const levelBand = (x: XStrings, level: number) => x.level.bands[String(Math.min(7, Math.max(1, Math.floor(level))))];
export const fmtLevel = (level: number) => level.toFixed(1);
