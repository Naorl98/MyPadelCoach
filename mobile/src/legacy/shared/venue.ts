// Quick actions of a venue card. Every link is built from details stored in the app's own database:
// opening a card or tapping an action never asks a places provider for anything.

export interface NavTarget { lat: number; lng: number }
export const navLinks = (p: NavTarget, label?: string) => ({
  google: `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`,
  waze: `https://waze.com/ul?ll=${p.lat},${p.lng}&navigate=yes`,
  apple: `https://maps.apple.com/?daddr=${p.lat},${p.lng}${label ? `&q=${encodeURIComponent(label)}` : ''}`,
  /** a plain web map, for a device with none of the apps */
  web: `https://www.openstreetmap.org/?mlat=${p.lat}&mlon=${p.lng}#map=17/${p.lat}/${p.lng}`,
});

/** The same choices for a venue whose verified address is known but whose coordinates are not: each app searches the address itself. */
export const navLinksByAddress = (address: string) => {
  const q = encodeURIComponent(address);
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${q}`,
    waze: `https://waze.com/ul?q=${q}&navigate=yes`,
    apple: `https://maps.apple.com/?daddr=${q}`,
    web: `https://www.openstreetmap.org/search?query=${q}`,
  };
};
/** Navigation links for a venue: exact coordinates when stored, otherwise its verified address; null when neither is known. */
export const venueNavLinks = (v: { location?: NavTarget | null; address?: string | null; name: string }) =>
  v.location ? navLinks(v.location, v.name) : v.address ? navLinksByAddress(v.address) : null;

/** A phone number as people read it in Israel: 03-555-0100, 052-555-0100. Anything else is shown as stored. */
export function formatPhone(raw: string): string {
  const d = raw.replace(/[^0-9+*]/g, '');
  const local = d.startsWith('+972') ? `0${d.slice(4)}` : d;
  if (/^0[23489]\d{7}$/.test(local)) return `${local.slice(0, 2)}-${local.slice(2, 5)}-${local.slice(5)}`;
  if (/^0[57]\d{8}$/.test(local)) return `${local.slice(0, 3)}-${local.slice(3, 6)}-${local.slice(6)}`;
  if (/^1[78]00\d{6}$/.test(local)) return `${local.slice(0, 4)}-${local.slice(4, 7)}-${local.slice(7)}`;
  return raw.trim();
}

/** Levels offered on a match proposal (free text is stored; these are the suggestions). */
export const GAME_LEVELS = ['מתחילים', '2.0', '2.5', '3.0', '3.5', '4.0', '4.5', '5.0+', 'כל הרמות'];
