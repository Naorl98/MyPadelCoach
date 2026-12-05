// Recognising a venue a search found: pure rules, shared by the sync and its tests.

const NOISE = /\b(padel|club|center|centre|sport|sports|courts?|the)\b|פאדל|מועדון|מרכז|מגרשי|מגרש|ספורט/g;
export const normName = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[֑-ׇ̀-ͯ]/g, '').replace(NOISE, ' ').replace(/[^a-z0-9א-ת]+/g, ' ').trim();
export function distM(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371000;
}
export interface Found { externalId: string; name: string | null; nameHe?: string | null; nameEn?: string | null; city?: string | null; address?: string | null; lat?: number | null; lng?: number | null; phone?: string | null; website?: string | null }
export interface Known { id: string; name: string; name_he: string | null; name_en: string | null; aliases: string; city: string | null; lat: number | null; lng: number | null; status: string }

/**
 * same: this is that venue (attach the provider id). maybe: could be the same venue or a branch next to it; a
 * person decides. new: nothing like it is known.
 */
export function matchVenue(f: Found, known: Known[]): { kind: 'same' | 'maybe' | 'new'; id?: string } {
  const names = [f.name, f.nameHe, f.nameEn].filter(Boolean).map((n) => normName(n!)).filter(Boolean);
  const here = f.lat != null && f.lng != null ? { lat: f.lat, lng: f.lng } : null;
  let maybe: string | undefined;
  for (const k of known) {
    const kn = [k.name, k.name_he, k.name_en, ...k.aliases.split('\n')].filter(Boolean).map((n) => normName(n!)).filter(Boolean);
    const exact = names.some((n) => kn.includes(n));
    const similar = exact || names.some((n) => kn.some((x) => (n.length >= 3 && x.includes(n)) || (x.length >= 3 && n.includes(x))));
    const d = here && k.lat !== null && k.lng !== null ? distM(here, { lat: k.lat, lng: k.lng }) : null;
    const sameCity = !!f.city && !!k.city && f.city.trim() === k.city.trim();
    const unknownPlace = d === null && (!f.city || !k.city);
    if (exact && (d !== null ? d < 300 : sameCity)) return { kind: 'same', id: k.id };
    // The same name far away, or in another city, is another branch. A similar name nearby, any venue on the same
    // spot, or the same name where one side has no place to compare, needs a person.
    if ((similar && (d !== null ? d < 2000 : sameCity)) || (d !== null && d < 120) || (exact && unknownPlace)) maybe ??= k.id;
  }
  return maybe ? { kind: 'maybe', id: maybe } : { kind: 'new' };
}


export const cleanPhone = (p: unknown) => (typeof p === 'string' && /^\+?[0-9][0-9 ()*-]{5,22}$/.test(p.split(';')[0].trim()) ? p.split(';')[0].trim() : null);
export const cleanUrl = (u: unknown) => (typeof u === 'string' && /^https:\/\/[^\s<>"']+$/i.test(u.trim()) ? u.trim().slice(0, 300) : null);

/** OSM elements tagged as padel. A named element is a venue; unnamed pitches are single courts and are not venues by themselves. */
export function parseOverpass(data: { elements?: any[] }): { found: Found[]; unnamed: number } {
  const found: Found[] = [];
  let unnamed = 0;
  for (const e of data.elements ?? []) {
    const tg = e.tags ?? {};
    const lat = e.lat ?? e.center?.lat ?? null, lng = e.lon ?? e.center?.lon ?? null;
    const name = tg.name ?? tg['name:he'] ?? tg['name:en'] ?? null;
    if (!name) { unnamed++; continue; }
    const street = [tg['addr:street'], tg['addr:housenumber']].filter(Boolean).join(' ');
    found.push({
      externalId: `${e.type}/${e.id}`, name: String(name).slice(0, 60), nameHe: tg['name:he'] ?? null, nameEn: tg['name:en'] ?? null, city: tg['addr:city'] ?? null,
      address: street ? [street, tg['addr:city']].filter(Boolean).join(', ').slice(0, 160) : null, lat, lng,
      phone: cleanPhone(tg.phone ?? tg['contact:phone']), website: cleanUrl(tg.website ?? tg['contact:website']),
    });
  }
  // several elements of one venue (the centre and its pitches all carrying the name) collapse to one
  const seen = new Map<string, Found>();
  for (const f of found) {
    const key = normName(f.name!) + '|' + (f.lat != null ? `${f.lat.toFixed(2)},${f.lng!.toFixed(2)}` : f.city ?? '');
    const have = seen.get(key);
    if (!have) seen.set(key, f);
    else for (const k of ['phone', 'website', 'address', 'city'] as const) have[k] ??= f[k];
  }
  return { found: [...seen.values()], unnamed };
}
