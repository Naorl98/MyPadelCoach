// What the quick actions of a venue card open. Links only, built from the details the server stored: nothing here
// (or anywhere in the app) asks a maps or places service about the venue. Pure, so the Node tests exercise it.
import type { Venue } from '../../../web/src/client/api';
import { venueNavLinks } from '../../../web/src/shared/venue';

export interface BookingAction { kind: 'book' | 'site'; /** tried in this order until one opens */ urls: string[] }
/** "הזמנת מגרש" (the booking app first, then the booking page) or "לאתר המתחם"; null when there is nowhere to go. */
export function bookingAction(v: Pick<Venue, 'booking' | 'bookingAppUrl' | 'bookingUrl' | 'website'>): BookingAction | null {
  if (v.booking === 'book') {
    const urls = [v.bookingAppUrl, v.bookingUrl].filter((u): u is string => !!u);
    return urls.length ? { kind: 'book', urls } : null;
  }
  if (v.booking === 'site' && v.website) return { kind: 'site', urls: [v.website] };
  return null;
}

export type NavApp = 'google' | 'waze' | 'apple' | 'web';
/** Navigation choices for a venue with a stored location or a verified address. Apple Maps is offered on iOS only. */
export function navOptions(v: Pick<Venue, 'location' | 'name'> & { address?: string | null }, os: string): { app: NavApp; url: string }[] {
  const l = venueNavLinks(v);
  if (!l) return [];
  const apps: NavApp[] = os === 'ios' ? ['google', 'waze', 'apple', 'web'] : ['google', 'waze', 'web'];
  return apps.map((app) => ({ app, url: l[app] }));
}

/** Opens the first address that can be opened. false: none could. */
export async function openFirst(urls: string[], open: (url: string) => Promise<unknown>): Promise<boolean> {
  for (const u of urls) {
    try { await open(u); return true; } catch { /* not installed, or refused: the next one */ }
  }
  return false;
}
