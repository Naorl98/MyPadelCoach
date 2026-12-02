// "מחבטים יד שנייה": members list a used padel racket, buyers contact the seller through chat.
//
// The app takes no payment and makes no promise about the racket: it shows what the seller stated and
// five photos of the actual racket, one per required angle. A listing cannot be published without all five,
// and that is decided here, not in the form. Draft photos are served to their owner only.
import { z } from 'zod';
import type { Session } from './auth';
import { serveObject } from './api';
import type { Env } from './env';
import { HttpError, json, logSafe, newId, now, readJson } from './lib';
import { avatarUrl } from './social';
import { ANGLES, type Angle } from '../shared/rackets';

const PAGE = 20;
const PHOTO_MAX = 3 * 1024 * 1024;
const MAX_OPEN = 30; // drafts and published listings one member may hold
const key = (id: string, angle: string) => `listings/${id}/${angle}`;
const photoUrl = (id: string, angle: string, rev: number) => `/api/market/${id}/photos/${angle}?r=${rev}`;

interface Row {
  id: string; user_id: string; brand: string; model: string; shape: string | null; price_ils: number | null; description: string;
  condition: string | null; damage: string | null; damage_note: string; matches_kind: string | null; matches_n: number | null;
  status: 'draft' | 'published' | 'sold'; created_at: number; updated_at: number; published_at: number | null; sold_at: number | null;
}

// A draft may be saved half empty; publish() decides whether it is complete.
const Fields = z.object({
  brand: z.string().trim().max(40),
  model: z.string().trim().max(60),
  shape: z.enum(['round', 'teardrop', 'diamond', 'unknown']).nullable(),
  priceIls: z.number().int().min(1).max(100_000).nullable(),
  description: z.string().trim().max(2000),
  condition: z.enum(['new', 'like_new', 'good', 'fair', 'worn']).nullable(),
  damage: z.enum(['none_known', 'has']).nullable(),
  damageNote: z.string().trim().max(600),
  matchesKind: z.enum(['exact', 'approx', 'unknown']).nullable(),
  matchesN: z.number().int().min(0).max(5000).nullable(),
}).partial();

/** What still stops this listing from being published. Empty: it is complete. */
export function missingFields(r: Row): string[] {
  const m: string[] = [];
  if (!r.brand) m.push('brand');
  if (!r.model) m.push('model');
  if (!r.shape) m.push('shape');
  if (!r.price_ils) m.push('priceIls');
  if (r.description.length < 10) m.push('description');
  if (!r.condition) m.push('condition');
  if (!r.damage) m.push('damage'); // "no known damage" has to be stated, not assumed
  else if (r.damage === 'has' && r.damage_note.length < 3) m.push('damageNote');
  if (!r.matches_kind) m.push('matchesKind');
  else if (r.matches_kind !== 'unknown' && r.matches_n === null) m.push('matchesN');
  return m;
}

const photosOf = async (env: Env, ids: string[]) => {
  const out = new Map<string, Partial<Record<Angle, number>>>();
  if (!ids.length) return out;
  const rows = (await env.DB.prepare(`SELECT listing_id, angle, rev FROM listing_photos WHERE listing_id IN (${ids.map(() => '?').join(',')})`).bind(...ids).all<{ listing_id: string; angle: Angle; rev: number }>()).results ?? [];
  for (const r of rows) out.set(r.listing_id, { ...(out.get(r.listing_id) ?? {}), [r.angle]: r.rev });
  return out;
};

const NOT_BLOCKED = (v: string) => `NOT EXISTS (SELECT 1 FROM blocks bl WHERE (bl.blocker_id = ${v} AND bl.blocked_id = l.user_id) OR (bl.blocker_id = l.user_id AND bl.blocked_id = ${v}))`;
const SELECT = `SELECT l.*, u.username AS s_username, IFNULL(u.display_name, u.username) AS s_name, u.avatar_rev AS s_avatar FROM listings l JOIN users u ON u.id = l.user_id`;

function view(r: Row & { s_username: string; s_name: string; s_avatar: number | null }, revs: Partial<Record<Angle, number>>, viewer: string) {
  const mine = r.user_id === viewer;
  const photos = Object.fromEntries(ANGLES.map((a) => [a, revs[a] ? photoUrl(r.id, a, revs[a]!) : null])) as Record<Angle, string | null>;
  return {
    id: r.id, mine, status: r.status, brand: r.brand, model: r.model, shape: r.shape, priceIls: r.price_ils, description: r.description,
    condition: r.condition, damage: r.damage, damageNote: r.damage_note, matchesKind: r.matches_kind, matchesN: r.matches_n,
    seller: { username: r.s_username, name: r.s_name, avatarUrl: avatarUrl(r.s_username, r.s_avatar) },
    photos, missingPhotos: ANGLES.filter((a) => !revs[a]), missingFields: mine ? missingFields(r) : [],
    createdAt: r.created_at, publishedAt: r.published_at, soldAt: r.sold_at,
  };
}

/** A listing this viewer may open: their own in any state, or a published or sold one across no block. */
async function visible(env: Env, id: string, viewer: string) {
  const r = await env.DB.prepare(`${SELECT} WHERE l.id = ?2 AND (l.user_id = ?1 OR (l.status IN ('published', 'sold') AND u.deleted_at IS NULL AND ${NOT_BLOCKED('?1')}))`).bind(viewer, id).first<any>();
  if (!r) throw new HttpError(404, 'not_found');
  return r as Row & { s_username: string; s_name: string; s_avatar: number | null };
}
export const listingVisible = (env: Env, id: string, viewer: string) => visible(env, id, viewer).then((r) => ({ id: r.id, sellerId: r.user_id, status: r.status }), () => null);

/** Cards for listings linked in a conversation, as this reader may see them now. */
export async function listingCards(env: Env, viewer: string, ids: string[]) {
  const out: Record<string, unknown> = {};
  if (!ids.length) return out;
  const rows = (await env.DB.prepare(`${SELECT} WHERE l.id IN (${ids.map(() => '?').join(',')}) AND (l.user_id = ?${ids.length + 1} OR (l.status IN ('published', 'sold') AND u.deleted_at IS NULL AND ${NOT_BLOCKED(`?${ids.length + 1}`)}))`)
    .bind(...ids, viewer).all<any>()).results ?? [];
  const revs = await photosOf(env, rows.map((r) => r.id));
  for (const r of rows) {
    const front = revs.get(r.id)?.front;
    out[r.id] = { id: r.id, brand: r.brand, model: r.model, priceIls: r.price_ils, status: r.status, photoUrl: front ? photoUrl(r.id, 'front', front) : null };
  }
  return out;
}

async function removeListing(env: Env, id: string) {
  // unreachable first, then the objects, then the rows
  await env.DB.prepare(`UPDATE listings SET status = 'draft', updated_at = ? WHERE id = ?`).bind(now(), id).run();
  await env.MEDIA.delete(ANGLES.map((a) => key(id, a)));
  await env.DB.batch([
    env.DB.prepare('DELETE FROM listing_photos WHERE listing_id = ?').bind(id),
    env.DB.prepare('DELETE FROM listings WHERE id = ?').bind(id),
  ]);
}
export async function deleteListingsOf(env: Env, userId: string) {
  const rows = (await env.DB.prepare('SELECT id FROM listings WHERE user_id = ?').bind(userId).all<{ id: string }>()).results ?? [];
  for (const r of rows) await removeListing(env, r.id);
}

const sniff = (b: Uint8Array) =>
  b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? 'image/jpeg'
  : b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? 'image/png'
  : b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50 ? 'image/webp'
  : null;

export async function routeMarket(req: Request, env: Env, p: string, m: string, s: Session, url: URL): Promise<Response | null> {
  if (!/^\/api\/market(\/|$)/.test(p)) return null;
  const uid = s.userId;
  const t = now();

  if (p === '/api/market' && m === 'GET') {
    const cur = /^(\d+)_(l_[a-z0-9]+)$/.exec(url.searchParams.get('cursor') ?? '');
    const q = (url.searchParams.get('q') ?? '').trim().slice(0, 40).replace(/[%_]/g, '');
    const shape = url.searchParams.get('shape');
    // available first would hide nothing useful: newest first, sold ones stay visible and are marked
    const rows = (await env.DB.prepare(`${SELECT} WHERE l.status IN ('published', 'sold') AND u.deleted_at IS NULL AND ${NOT_BLOCKED('?1')}
        AND (?2 IS NULL OR l.published_at < ?2 OR (l.published_at = ?2 AND l.id < ?3))
        AND (?4 = '' OR l.brand LIKE ?5 OR l.model LIKE ?5)
        AND (?6 IS NULL OR l.shape = ?6)
        AND NOT EXISTS (SELECT 1 FROM flags f WHERE f.reporter_id = ?1 AND f.target_type = 'listing' AND f.target_id = l.id)
        ORDER BY l.published_at DESC, l.id DESC LIMIT ${PAGE + 1}`)
      .bind(uid, cur ? Number(cur[1]) : null, cur ? cur[2] : null, q, `%${q}%`, shape && ['round', 'teardrop', 'diamond', 'unknown'].includes(shape) ? shape : null).all<any>()).results ?? [];
    const page = rows.slice(0, PAGE);
    const revs = await photosOf(env, page.map((r) => r.id));
    const last = page[page.length - 1];
    return json({ listings: page.map((r) => view(r, revs.get(r.id) ?? {}, uid)), next: rows.length > PAGE ? `${last.published_at}_${last.id}` : null });
  }
  if (p === '/api/market/mine' && m === 'GET') {
    const rows = (await env.DB.prepare(`${SELECT} WHERE l.user_id = ? ORDER BY l.updated_at DESC LIMIT 60`).bind(uid).all<any>()).results ?? [];
    const revs = await photosOf(env, rows.map((r) => r.id));
    return json({ listings: rows.map((r) => view(r, revs.get(r.id) ?? {}, uid)) });
  }
  if (p === '/api/market' && m === 'POST') {
    const b = Fields.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_listing', b.error.issues[0].path.join('.'));
    const n = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM listings WHERE user_id = ?1 AND status != 'sold') AS open, (SELECT COUNT(*) FROM listings WHERE user_id = ?1 AND created_at > ?2) AS today`).bind(uid, t - 24 * 3600_000).first<{ open: number; today: number }>();
    if ((n?.open ?? 0) >= MAX_OPEN || (n?.today ?? 0) >= 10) throw new HttpError(429, 'too_many_listings');
    const id = newId('l_');
    const d = b.data;
    await env.DB.prepare(`INSERT INTO listings (id, user_id, brand, model, shape, price_ils, description, condition, damage, damage_note, matches_kind, matches_n, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)`)
      .bind(id, uid, d.brand ?? '', d.model ?? '', d.shape ?? null, d.priceIls ?? null, d.description ?? '', d.condition ?? null, d.damage ?? null, d.damageNote ?? '', d.matchesKind ?? null, d.matchesKind === 'unknown' ? null : d.matchesN ?? null, t, t).run();
    return json({ listing: view(await visible(env, id, uid), {}, uid) }, 201);
  }

  const lm = /^\/api\/market\/(l_[a-z0-9]+)(\/.*)?$/.exec(p);
  if (!lm) return null;
  const id = lm[1], sub = lm[2] ?? '';

  // ---- anyone who may see the listing ---------------------------------------------------------------
  if (sub === '' && m === 'GET') {
    const r = await visible(env, id, uid);
    return json({ listing: view(r, (await photosOf(env, [id])).get(id) ?? {}, uid) });
  }
  const ph = /^\/photos\/(front|back|right|left|top)$/.exec(sub);
  if (ph && m === 'GET') {
    await visible(env, id, uid); // a draft is visible to its owner only, so its photos are too
    return serveObject(req, env, key(id, ph[1]), 'private, max-age=86400');
  }

  // ---- the seller only --------------------------------------------------------------------------------
  const own = await env.DB.prepare('SELECT * FROM listings WHERE id = ? AND user_id = ?').bind(id, uid).first<Row>();
  if (!own) throw new HttpError(404, 'not_found'); // somebody else's listing has nothing to edit

  if (ph && m === 'PUT') {
    const len = Number(req.headers.get('content-length') ?? -1);
    if (len <= 0 || len > PHOTO_MAX) throw new HttpError(413, 'photo_too_large');
    const bytes = new Uint8Array(await req.arrayBuffer());
    if (bytes.length > PHOTO_MAX) throw new HttpError(413, 'photo_too_large');
    const type = sniff(bytes);
    if (!type) throw new HttpError(415, 'unsupported_type');
    await env.MEDIA.put(key(id, ph[1]), bytes, { httpMetadata: { contentType: type } });
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO listing_photos (listing_id, angle, rev, content_type, size_bytes) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (listing_id, angle) DO UPDATE SET rev = excluded.rev, content_type = excluded.content_type, size_bytes = excluded.size_bytes`).bind(id, ph[1], t, type, bytes.length),
      env.DB.prepare('UPDATE listings SET updated_at = ? WHERE id = ?').bind(t, id),
    ]);
    return json({ angle: ph[1], url: photoUrl(id, ph[1], t) });
  }
  if (ph && m === 'DELETE') {
    // a published listing always has its five angles: there a photo is replaced, never removed
    if (own.status !== 'draft') throw new HttpError(409, 'photo_required');
    await env.DB.prepare('DELETE FROM listing_photos WHERE listing_id = ? AND angle = ?').bind(id, ph[1]).run();
    await env.MEDIA.delete(key(id, ph[1]));
    return json({ ok: true });
  }
  if (sub === '' && m === 'PATCH') {
    const b = Fields.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_listing', b.error.issues[0].path.join('.'));
    const d = b.data;
    const kind = d.matchesKind === undefined ? own.matches_kind : d.matchesKind;
    const next: Row = {
      ...own, brand: d.brand ?? own.brand, model: d.model ?? own.model, shape: d.shape === undefined ? own.shape : d.shape, price_ils: d.priceIls === undefined ? own.price_ils : d.priceIls,
      description: d.description ?? own.description, condition: d.condition === undefined ? own.condition : d.condition, damage: d.damage === undefined ? own.damage : d.damage,
      damage_note: d.damageNote ?? own.damage_note, matches_kind: kind, matches_n: kind === 'unknown' ? null : d.matchesN === undefined ? own.matches_n : d.matchesN,
    };
    // what buyers already see cannot be edited into an incomplete listing
    const miss = own.status === 'draft' ? [] : missingFields(next);
    if (miss.length) return json({ error: 'incomplete', missingFields: miss }, 400);
    await env.DB.prepare(`UPDATE listings SET brand = ?, model = ?, shape = ?, price_ils = ?, description = ?, condition = ?, damage = ?, damage_note = ?, matches_kind = ?, matches_n = ?, updated_at = ? WHERE id = ?`)
      .bind(next.brand, next.model, next.shape, next.price_ils, next.description, next.condition, next.damage, next.damage_note, next.matches_kind, next.matches_n, t, id).run();
    return json({ listing: view(await visible(env, id, uid), (await photosOf(env, [id])).get(id) ?? {}, uid) });
  }
  if (sub === '/publish' && m === 'POST') {
    if (own.status === 'published') return json({ status: 'published' });
    const miss = missingFields(own);
    const revs = (await photosOf(env, [id])).get(id) ?? {};
    const missingPhotos: Angle[] = [];
    for (const a of ANGLES) if (!revs[a] || !(await env.MEDIA.head(key(id, a)))) missingPhotos.push(a); // the object itself, not only the row
    if (miss.length || missingPhotos.length) return json({ error: missingPhotos.length ? 'photos_missing' : 'incomplete', missingFields: miss, missingPhotos }, 400);
    await env.DB.prepare(`UPDATE listings SET status = 'published', published_at = IFNULL(published_at, ?), sold_at = NULL, updated_at = ? WHERE id = ?`).bind(t, t, id).run();
    logSafe('listing.published', { listingId: id });
    return json({ status: 'published' });
  }
  if (sub === '/sold' && m === 'POST') {
    if (own.status === 'draft') throw new HttpError(409, 'not_published');
    await env.DB.prepare(`UPDATE listings SET status = 'sold', sold_at = ?, updated_at = ? WHERE id = ?`).bind(t, t, id).run();
    return json({ status: 'sold' });
  }
  if (sub === '/unpublish' && m === 'POST') {
    // back to a private draft: hidden from the marketplace and from chats that link to it
    await env.DB.prepare(`UPDATE listings SET status = 'draft', sold_at = NULL, updated_at = ? WHERE id = ?`).bind(t, id).run();
    return json({ status: 'draft' });
  }
  if (sub === '' && m === 'DELETE') {
    await removeListing(env, id);
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}
