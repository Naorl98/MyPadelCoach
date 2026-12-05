// "קהילות מגרשים": the venue directory, one chat community per verified venue, venue details and the review queue.
//
// `courts` is the canonical venue record. Everything here reads and writes the app database only: browsing,
// searching, opening a community, its quick actions (booking link, dialer, navigation) and match proposals
// never call a discovery provider. Providers are used only by the scheduled sync (venuesync.ts).
import { z } from 'zod';
import type { Session } from './auth';
import type { Env } from './env';
import { HttpError, json, logSafe, newId, now, readJson } from './lib';
import { syncStatus, runVenueSync, setSyncSettings } from './venuesync';

export const DETAIL_FIELDS = ['address', 'phone', 'website', 'booking_url', 'booking_app_url', 'location'] as const;
type DetailField = (typeof DETAIL_FIELDS)[number];
type Details = Partial<Record<DetailField, { source: string; verifiedAt: number | null }>>;

export interface CourtRow {
  id: string; name: string; city: string | null; status: 'active' | 'suggested' | 'rejected'; suggested_by: string | null; created_at: number;
  name_he: string | null; name_en: string | null; aliases: string; search_lc: string; description: string | null; address: string | null; lat: number | null; lng: number | null;
  phone: string | null; website: string | null; booking_url: string | null; booking_app_url: string | null; courts_n: number | null; details_json: string; source: string;
  evidence_json: string | null; verified_at: number | null; verified_by: string | null; merged_into: string | null; closed_at: number | null; updated_at: number | null;
}

export async function isAdmin(env: Env, uid: string): Promise<boolean> {
  const list = (env.ADMIN_USERNAMES ?? '').split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  if (!list.length) return false;
  const u = await env.DB.prepare('SELECT username_lc FROM users WHERE id = ? AND deleted_at IS NULL').bind(uid).first<{ username_lc: string | null }>();
  return !!u?.username_lc && list.includes(u.username_lc);
}

export const searchKey = (c: { name: string; name_he?: string | null; name_en?: string | null; aliases?: string | null; city?: string | null }) =>
  [c.name, c.name_he, c.name_en, c.aliases, c.city].filter(Boolean).join(' ').toLowerCase().replace(/\s+/g, ' ').slice(0, 600);

/** Only an outbound link a browser or phone can open safely. */
const HttpUrl = z.string().trim().max(300).refine((u) => /^https:\/\/[^\s<>"']+$/i.test(u), 'https_only');
const AppUrl = z.string().trim().max(300).refine((u) => /^[a-z][a-z0-9+.-]{1,30}:\/\/[^\s<>"']+$/i.test(u) && !/^(javascript|data|file|vbscript):/i.test(u), 'bad_scheme');
const Phone = z.string().trim().max(24).refine((p) => /^\+?[0-9][0-9 ()*-]{5,22}$/.test(p), 'bad_phone');
const VenueIn = z.object({
  name: z.string().trim().min(2).max(60).optional(), nameHe: z.string().trim().max(60).nullable().optional(), nameEn: z.string().trim().max(60).nullable().optional(),
  aliases: z.array(z.string().trim().min(1).max(60)).max(10).optional(), city: z.string().trim().max(40).nullable().optional(), description: z.string().trim().max(300).nullable().optional(),
  address: z.string().trim().max(160).nullable().optional(), lat: z.number().min(29).max(34).nullable().optional(), lng: z.number().min(34).max(36.5).nullable().optional(),
  phone: Phone.nullable().optional(), website: HttpUrl.nullable().optional(), bookingUrl: HttpUrl.nullable().optional(), bookingAppUrl: AppUrl.nullable().optional(),
  courtsN: z.number().int().min(1).max(60).nullable().optional(),
  /** Who gave these details: the venue itself, or the admin's own check. */
  source: z.enum(['venue', 'admin', 'osm', 'member']).default('admin'),
});

const detailsOf = (c: CourtRow): Details => { try { return JSON.parse(c.details_json || '{}') as Details; } catch { return {}; } };
const verified = (d: Details, f: DetailField) => !!d[f]?.verifiedAt;

export const telHref = (phone: string) => `tel:${phone.replace(/[^0-9+*]/g, '')}`;

/** The venue as members see it. A detail that nobody verified is not sent, so no button can lead to an unchecked destination. */
export function venueView(c: CourtRow) {
  const d = detailsOf(c);
  const loc = verified(d, 'location') && c.lat !== null && c.lng !== null ? { lat: c.lat, lng: c.lng } : null;
  const shown: Record<string, { source: string; verifiedAt: number | null }> = {};
  for (const f of DETAIL_FIELDS) if (verified(d, f)) shown[f] = d[f]!;
  const phone = verified(d, 'phone') ? c.phone : null;
  const bookingUrl = verified(d, 'booking_url') ? c.booking_url : null, website = verified(d, 'website') ? c.website : null;
  return {
    id: c.id, name: c.name, nameHe: c.name_he, nameEn: c.name_en, city: c.city, description: c.description, closed: !!c.closed_at, courtsN: c.courts_n,
    address: verified(d, 'address') ? c.address : null, location: loc,
    phone, phoneHref: phone ? telHref(phone) : null,
    website, bookingUrl, bookingAppUrl: bookingUrl && verified(d, 'booking_app_url') ? c.booking_app_url : null,
    // "הזמנת מגרש" only for a link that books at this venue; a plain site is labelled as a site
    booking: bookingUrl ? ('book' as const) : website ? ('site' as const) : null,
    details: shown,
    attribution: Object.values(shown).some((x) => x.source === 'osm') ? ('osm' as const) : null,
  };
}

/** The venue's community conversation, created once. Safe to call twice at the same moment. */
export async function ensureCommunity(env: Env, courtId: string, creator: string): Promise<string> {
  const have = await env.DB.prepare('SELECT conversation_id FROM venue_communities WHERE court_id = ?').bind(courtId).first<{ conversation_id: string }>();
  if (have) return have.conversation_id;
  const c = await env.DB.prepare(`SELECT name FROM courts WHERE id = ? AND status = 'active'`).bind(courtId).first<{ name: string }>();
  if (!c) throw new HttpError(404, 'not_found');
  const id = newId('t_'), t = now();
  await env.DB.prepare(`INSERT INTO conversations (id, kind, title, created_by, created_at, last_message_at) VALUES (?, 'group', ?, ?, ?, ?)`).bind(id, c.name, creator, t, t).run();
  // the venue's primary key decides: whoever comes second keeps the first community and removes their own empty one
  const r = await env.DB.prepare('INSERT INTO venue_communities (court_id, conversation_id, created_at) VALUES (?, ?, ?) ON CONFLICT (court_id) DO NOTHING').bind(courtId, id, t).run();
  if (r.meta.changes) return id;
  await env.DB.prepare('DELETE FROM conversations WHERE id = ?').bind(id).run();
  return (await env.DB.prepare('SELECT conversation_id FROM venue_communities WHERE court_id = ?').bind(courtId).first<{ conversation_id: string }>())!.conversation_id;
}

/** The venue behind a conversation, if it is a venue community. */
export const venueOfConversation = (env: Env, convId: string) =>
  env.DB.prepare('SELECT c.* FROM venue_communities vc JOIN courts c ON c.id = vc.court_id WHERE vc.conversation_id = ?').bind(convId).first<CourtRow>();

const COMMUNITY = `(SELECT json_object('id', vc.conversation_id,
    'members', (SELECT COUNT(*) FROM conversation_members m WHERE m.conversation_id = vc.conversation_id AND m.state = 'active'),
    'state', (SELECT m.state FROM conversation_members m WHERE m.conversation_id = vc.conversation_id AND m.user_id = ?1),
    'muted', (SELECT m.muted FROM conversation_members m WHERE m.conversation_id = vc.conversation_id AND m.user_id = ?1),
    'unread', (SELECT COUNT(*) FROM messages x JOIN conversation_members m ON m.conversation_id = x.conversation_id AND m.user_id = ?1 AND m.state = 'active'
        WHERE x.conversation_id = vc.conversation_id AND x.id > m.last_read_id AND x.user_id != ?1 AND x.deleted_at IS NULL),
    'games', (SELECT COUNT(*) FROM games g WHERE g.conversation_id = vc.conversation_id AND g.status = 'open' AND g.starts_at > ?2))
    FROM venue_communities vc WHERE vc.court_id = c.id)`;

function communityView(raw: string | null) {
  const j = raw ? (JSON.parse(raw) as { id: string; members: number; state: string | null; muted: number | null; unread: number; games: number }) : null;
  // before joining, a member sees that the community exists, how many people are in it and how many open match proposals it has: no messages, no names
  return { id: j?.state === 'active' ? j.id : null, members: j?.members ?? 0, joined: j?.state === 'active', banned: j?.state === 'removed', muted: !!j?.muted, unread: j?.state === 'active' ? j.unread : 0, openGames: j?.games ?? 0 };
}

async function applyVenue(env: Env, c: CourtRow, d: z.infer<typeof VenueIn>, t: number) {
  const det = detailsOf(c);
  const mark = (f: DetailField, value: unknown) => { if (value === null || value === '') delete det[f]; else det[f] = { source: d.source, verifiedAt: t }; };
  const next = { ...c };
  if (d.name !== undefined) next.name = d.name;
  if (d.nameHe !== undefined) next.name_he = d.nameHe || null;
  if (d.nameEn !== undefined) next.name_en = d.nameEn || null;
  if (d.aliases !== undefined) next.aliases = d.aliases.join('\n');
  if (d.city !== undefined) next.city = d.city || null;
  if (d.description !== undefined) next.description = d.description || null;
  if (d.courtsN !== undefined) next.courts_n = d.courtsN;
  if (d.address !== undefined) { next.address = d.address || null; mark('address', next.address); }
  if (d.phone !== undefined) { next.phone = d.phone || null; mark('phone', next.phone); }
  if (d.website !== undefined) { next.website = d.website || null; mark('website', next.website); }
  if (d.bookingUrl !== undefined) { next.booking_url = d.bookingUrl || null; mark('booking_url', next.booking_url); }
  if (d.bookingAppUrl !== undefined) { next.booking_app_url = d.bookingAppUrl || null; mark('booking_app_url', next.booking_app_url); }
  if (d.lat !== undefined || d.lng !== undefined) {
    next.lat = d.lat ?? null; next.lng = d.lng ?? null;
    mark('location', next.lat !== null && next.lng !== null ? 1 : null);
    if (next.lat === null || next.lng === null) { next.lat = null; next.lng = null; }
  }
  await env.DB.prepare(`UPDATE courts SET name = ?, name_he = ?, name_en = ?, aliases = ?, city = ?, description = ?, courts_n = ?, address = ?, phone = ?, website = ?, booking_url = ?, booking_app_url = ?, lat = ?, lng = ?,
      details_json = ?, search_lc = ?, updated_at = ? WHERE id = ?`)
    .bind(next.name, next.name_he, next.name_en, next.aliases, next.city, next.description, next.courts_n, next.address, next.phone, next.website, next.booking_url, next.booking_app_url, next.lat, next.lng,
      JSON.stringify(det), searchKey(next), t, c.id).run();
  // the community is named after its venue; its messages are not touched
  await env.DB.prepare('UPDATE conversations SET title = ? WHERE id = (SELECT conversation_id FROM venue_communities WHERE court_id = ?)').bind(next.name, c.id).run();
}

/** Details a provider reported for a candidate become the venue's details at the moment an admin approves them. */
function adoptEvidence(c: CourtRow, t: number): string {
  const det = detailsOf(c);
  const src = c.source === 'osm' ? 'osm' : c.source === 'member' ? 'member' : 'admin';
  const has: Record<DetailField, unknown> = { address: c.address, phone: c.phone, website: c.website, booking_url: c.booking_url, booking_app_url: c.booking_app_url, location: c.lat !== null && c.lng !== null ? 1 : null };
  for (const f of DETAIL_FIELDS) if (has[f] && !det[f]?.verifiedAt) det[f] = { source: det[f]?.source ?? src, verifiedAt: t };
  return JSON.stringify(det);
}

export async function routeVenues(req: Request, env: Env, p: string, m: string, s: Session, url: URL): Promise<Response | null> {
  if (!/^\/api\/(venues|admin)(\/|$)/.test(p)) return null;
  if (!s.account) throw new HttpError(403, 'account_required');
  const uid = s.userId;
  const t = now();

  // ---- directory: the app database only ---------------------------------------------------------------
  if (p === '/api/venues' && m === 'GET') {
    const q = (url.searchParams.get('q') ?? '').trim().toLowerCase().replace(/[%_]/g, '').slice(0, 40);
    const city = (url.searchParams.get('city') ?? '').trim().slice(0, 40);
    const joined = url.searchParams.get('joined') === '1';
    const rows = (await env.DB.prepare(`SELECT c.*, ${COMMUNITY} AS community FROM courts c
        WHERE c.status = 'active' AND (?3 = '' OR c.search_lc LIKE ?4) AND (?5 = '' OR c.city = ?5)
        AND (?6 = 0 OR EXISTS (SELECT 1 FROM venue_communities vc JOIN conversation_members m ON m.conversation_id = vc.conversation_id WHERE vc.court_id = c.id AND m.user_id = ?1 AND m.state = 'active'))
        ORDER BY c.closed_at IS NOT NULL, c.city IS NULL, c.city, c.name LIMIT 200`).bind(uid, t, q, `%${q}%`, city, joined ? 1 : 0).all<CourtRow & { community: string | null }>()).results ?? [];
    const cities = (await env.DB.prepare(`SELECT city, COUNT(*) AS n FROM courts WHERE status = 'active' AND city IS NOT NULL GROUP BY city ORDER BY city`).all<{ city: string; n: number }>()).results ?? [];
    const mine = (await env.DB.prepare(`SELECT id, name, city FROM courts WHERE status = 'suggested' AND suggested_by = ? ORDER BY created_at DESC LIMIT 10`).bind(uid).all()).results ?? [];
    return json({
      venues: rows.map((c) => { const v = venueView(c); return { id: v.id, name: v.name, nameHe: v.nameHe, nameEn: v.nameEn, city: v.city, address: v.address, closed: v.closed, community: communityView(c.community) }; }),
      cities, suggested: mine, isAdmin: await isAdmin(env, uid),
    });
  }
  if (p === '/api/venues/suggest' && m === 'POST') {
    const b = z.object({ name: z.string().trim().min(2).max(60), city: z.string().trim().max(40).optional(), note: z.string().trim().max(200).optional() }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_court');
    const n = await env.DB.prepare(`SELECT COUNT(*) AS n FROM courts WHERE suggested_by = ? AND status = 'suggested'`).bind(uid).first<{ n: number }>();
    if ((n?.n ?? 0) >= 10) throw new HttpError(429, 'too_many_suggestions');
    const dup = await env.DB.prepare(`SELECT id, name, city, status FROM courts WHERE lower(name) = lower(?) AND IFNULL(city, '') = ? AND (status = 'active' OR suggested_by = ?)`).bind(b.data.name, b.data.city ?? '', uid).first<{ id: string; status: string }>();
    if (dup) return json({ venue: dup, existing: true });
    const id = newId('c_');
    await env.DB.prepare(`INSERT INTO courts (id, name, city, status, suggested_by, created_at, source, search_lc, evidence_json, updated_at) VALUES (?, ?, ?, 'suggested', ?, ?, 'member', ?, ?, ?)`)
      .bind(id, b.data.name, b.data.city || null, uid, t, searchKey({ name: b.data.name, city: b.data.city }), JSON.stringify({ note: b.data.note ?? null }), t).run();
    return json({ venue: { id, name: b.data.name, city: b.data.city || null, status: 'suggested' } }, 201);
  }

  const vm = /^\/api\/venues\/(c_[a-z0-9_]+)(\/join|\/leave|\/mute|\/report)?$/.exec(p);
  if (vm) {
    const c = await env.DB.prepare(`SELECT c.*, ${COMMUNITY} AS community FROM courts c WHERE c.id = ?3 AND c.status = 'active'`).bind(uid, t, vm[1]).first<CourtRow & { community: string | null }>();
    if (!c) throw new HttpError(404, 'not_found');
    if (!vm[2] && m === 'GET') return json({ venue: { ...venueView(c), community: communityView(c.community) } });
    if (vm[2] === '/join' && m === 'POST') {
      if (c.closed_at) throw new HttpError(409, 'venue_closed');
      const conv = await ensureCommunity(env, c.id, uid);
      // somebody a moderator removed does not come back by joining again
      const r = await env.DB.prepare(`INSERT INTO conversation_members (conversation_id, user_id, role, state, updated_at, last_read_id) VALUES (?1, ?2, 'member', 'active', ?3, (SELECT IFNULL(MAX(id), 0) FROM messages WHERE conversation_id = ?1))
          ON CONFLICT (conversation_id, user_id) DO UPDATE SET state = 'active', updated_at = excluded.updated_at, last_read_id = excluded.last_read_id WHERE conversation_members.state IN ('left', 'declined', 'invited')`).bind(conv, uid, t).run();
      const st = await env.DB.prepare('SELECT state FROM conversation_members WHERE conversation_id = ? AND user_id = ?').bind(conv, uid).first<{ state: string }>();
      if (st?.state !== 'active') throw new HttpError(403, 'removed_from_community');
      void r;
      return json({ conversationId: conv, joined: true });
    }
    const conv = c.community ? (JSON.parse(c.community) as { id: string }).id : null;
    if (vm[2] === '/leave' && m === 'POST') {
      if (conv) {
        await env.DB.batch([
          env.DB.prepare(`UPDATE conversation_members SET state = 'left', muted = 0, updated_at = ? WHERE conversation_id = ? AND user_id = ? AND state = 'active'`).bind(t, conv, uid),
          // a place held in an open proposal is given back
          env.DB.prepare(`UPDATE games SET updated_at = ?, full_announced = 0 WHERE conversation_id = ? AND status = 'open' AND id IN (SELECT game_id FROM game_players WHERE user_id = ?)`).bind(t, conv, uid),
          env.DB.prepare(`DELETE FROM game_players WHERE user_id = ? AND game_id IN (SELECT id FROM games WHERE conversation_id = ? AND status = 'open' AND organizer_id != ?)`).bind(uid, conv, uid),
        ]);
      }
      return json({ joined: false });
    }
    if (vm[2] === '/mute' && m === 'POST') {
      const muted = ((await readJson(req)) as { muted?: unknown }).muted === true;
      if (conv) await env.DB.prepare(`UPDATE conversation_members SET muted = ? WHERE conversation_id = ? AND user_id = ? AND state = 'active'`).bind(muted ? 1 : 0, conv, uid).run();
      return json({ muted });
    }
    if (vm[2] === '/report' && m === 'POST') {
      const b = z.object({ field: z.enum(['phone', 'address', 'booking', 'website', 'closed', 'other']), note: z.string().trim().max(300).optional() }).safeParse(await readJson(req));
      if (!b.success) throw new HttpError(400, 'invalid_request');
      const day = await env.DB.prepare('SELECT COUNT(*) AS n FROM venue_reports WHERE reporter_id = ? AND created_at > ?').bind(uid, t - 24 * 3600_000).first<{ n: number }>();
      if ((day?.n ?? 0) >= 20) throw new HttpError(429, 'too_many_requests');
      await env.DB.prepare(`INSERT INTO venue_reports (id, court_id, reporter_id, field, note, created_at) VALUES (?, ?, ?, ?, ?, ?)
          ON CONFLICT (court_id, reporter_id, field) DO UPDATE SET note = excluded.note, status = 'open', created_at = excluded.created_at`).bind(newId('vr_'), c.id, uid, b.data.field, b.data.note ?? null, t).run();
      return json({ ok: true }, 201);
    }
    throw new HttpError(404, 'not_found');
  }

  // ---- review and maintenance: admins only -------------------------------------------------------------
  if (!p.startsWith('/api/admin/')) return null;
  if (!(await isAdmin(env, uid))) throw new HttpError(404, 'not_found');

  if (p === '/api/admin/venues' && m === 'GET') {
    const queue = (await env.DB.prepare(`SELECT c.*, (SELECT IFNULL(u.display_name, u.username) FROM users u WHERE u.id = c.suggested_by) AS by_name,
        (SELECT json_group_array(json_object('provider', e.provider, 'id', e.external_id)) FROM venue_external e WHERE e.court_id = c.id) AS ext
        FROM courts c WHERE c.status = 'suggested' ORDER BY c.created_at DESC LIMIT 200`).all<CourtRow & { by_name: string | null; ext: string }>()).results ?? [];
    const reports = (await env.DB.prepare(`SELECT r.id, r.court_id, r.field, r.note, r.created_at, c.name, c.city FROM venue_reports r JOIN courts c ON c.id = r.court_id WHERE r.status = 'open' ORDER BY r.created_at DESC LIMIT 100`).all()).results ?? [];
    const counts = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM courts WHERE status = 'active') AS verified, (SELECT COUNT(*) FROM courts WHERE status = 'active' AND closed_at IS NOT NULL) AS closed,
        (SELECT COUNT(*) FROM courts WHERE status = 'suggested') AS waiting, (SELECT COUNT(*) FROM venue_communities) AS communities`).first();
    return json({
      counts, reports, sync: await syncStatus(env),
      queue: queue.map((c) => ({
        id: c.id, name: c.name, city: c.city, source: c.source, suggestedBy: c.by_name, createdAt: c.created_at, address: c.address, phone: c.phone, website: c.website, bookingUrl: c.booking_url,
        lat: c.lat, lng: c.lng, evidence: c.evidence_json ? JSON.parse(c.evidence_json) : null, external: JSON.parse(c.ext || '[]'),
      })),
    });
  }
  if (p === '/api/admin/venues' && m === 'POST') {
    const b = VenueIn.extend({ name: z.string().trim().min(2).max(60) }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_venue', b.error.issues[0].path.join('.'));
    const id = newId('c_');
    await env.DB.prepare(`INSERT INTO courts (id, name, city, status, created_at, source, search_lc, verified_at, verified_by, updated_at) VALUES (?, ?, ?, 'active', ?, 'admin', ?, ?, ?, ?)`)
      .bind(id, b.data.name, b.data.city || null, t, searchKey({ name: b.data.name, city: b.data.city }), t, uid, t).run();
    await applyVenue(env, (await env.DB.prepare('SELECT * FROM courts WHERE id = ?').bind(id).first<CourtRow>())!, b.data, t);
    await ensureCommunity(env, id, uid);
    return json({ id }, 201);
  }
  if (p === '/api/admin/venues/sync' && m === 'PUT') {
    const b = z.object({ intervalDays: z.union([z.literal(7), z.literal(14), z.literal(30)]).optional(), osm: z.boolean().optional(), google: z.boolean().optional() }).safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_request');
    await setSyncSettings(env, b.data);
    return json({ sync: await syncStatus(env) });
  }
  if (p === '/api/admin/venues/sync/run' && m === 'POST') {
    const provider = z.enum(['osm', 'google']).safeParse(((await readJson(req)) as { provider?: unknown }).provider);
    if (!provider.success) throw new HttpError(400, 'invalid_request');
    const r = await runVenueSync(env, 'manual', provider.data);
    return json({ started: r, sync: await syncStatus(env) }, 202);
  }
  const rm = /^\/api\/admin\/venue-reports\/(vr_[a-z0-9]+)\/(resolve|dismiss)$/.exec(p);
  if (rm && m === 'POST') {
    await env.DB.prepare('UPDATE venue_reports SET status = ? WHERE id = ?').bind(rm[2] === 'resolve' ? 'resolved' : 'dismissed', rm[1]).run();
    return json({ ok: true });
  }
  // moderation of a community: a message is removed for everybody, a member is removed and cannot rejoin
  const mm = /^\/api\/admin\/messages\/(\d+)$/.exec(p);
  if (mm && m === 'DELETE') {
    await env.DB.prepare(`UPDATE messages SET deleted_at = ?, body = '' WHERE id = ? AND conversation_id IN (SELECT conversation_id FROM venue_communities)`).bind(t, Number(mm[1])).run();
    return json({ ok: true });
  }

  const am = /^\/api\/admin\/venues\/(c_[a-z0-9_]+)(\/verify|\/reject|\/merge|\/close|\/reopen|\/remove-member)?$/.exec(p);
  if (!am) throw new HttpError(404, 'not_found');
  const c = await env.DB.prepare('SELECT * FROM courts WHERE id = ?').bind(am[1]).first<CourtRow>();
  if (!c) throw new HttpError(404, 'not_found');
  if (!am[2] && m === 'GET') return json({ venue: { ...venueView(c), status: c.status, source: c.source, raw: { address: c.address, phone: c.phone, website: c.website, bookingUrl: c.booking_url, bookingAppUrl: c.booking_app_url, lat: c.lat, lng: c.lng, aliases: c.aliases ? c.aliases.split('\n') : [] } } });
  if (!am[2] && m === 'PATCH') {
    const b = VenueIn.safeParse(await readJson(req));
    if (!b.success) throw new HttpError(400, 'invalid_venue', b.error.issues[0].path.join('.'));
    await applyVenue(env, c, b.data, t);
    return json({ ok: true });
  }
  if (am[2] === '/verify' && m === 'POST') {
    if (c.status === 'rejected') throw new HttpError(409, 'rejected');
    await env.DB.prepare(`UPDATE courts SET status = 'active', verified_at = ?, verified_by = ?, details_json = ?, updated_at = ? WHERE id = ?`).bind(t, uid, adoptEvidence(c, t), t, c.id).run();
    const conv = await ensureCommunity(env, c.id, uid);
    logSafe('venue.verified', { courtId: c.id });
    return json({ ok: true, conversationId: conv });
  }
  if (am[2] === '/reject' && m === 'POST') {
    if (c.status === 'active') throw new HttpError(409, 'already_verified'); // a verified venue is closed or merged, never silently removed
    await env.DB.prepare(`UPDATE courts SET status = 'rejected', updated_at = ? WHERE id = ?`).bind(t, c.id).run();
    return json({ ok: true });
  }
  if (am[2] === '/close' && m === 'POST') {
    await env.DB.prepare('UPDATE courts SET closed_at = ?, updated_at = ? WHERE id = ?').bind(t, t, c.id).run();
    return json({ ok: true });
  }
  if (am[2] === '/reopen' && m === 'POST') {
    await env.DB.prepare('UPDATE courts SET closed_at = NULL, updated_at = ? WHERE id = ?').bind(t, c.id).run();
    return json({ ok: true });
  }
  if (am[2] === '/merge' && m === 'POST') {
    // this record is a duplicate of `into`: everything that pointed here points there, provider ids move along,
    // and a chat this record already had stays readable to its members as an ordinary group
    const into = String(((await readJson(req)) as { into?: unknown }).into ?? '');
    const target = await env.DB.prepare(`SELECT * FROM courts WHERE id = ? AND status = 'active'`).bind(into).first<CourtRow>();
    if (!target || target.id === c.id) throw new HttpError(400, 'bad_target');
    await env.DB.batch([
      env.DB.prepare('UPDATE posts SET court_id = ? WHERE court_id = ?').bind(target.id, c.id),
      env.DB.prepare('UPDATE games SET court_id = ? WHERE court_id = ?').bind(target.id, c.id),
      env.DB.prepare('INSERT OR IGNORE INTO user_courts (user_id, court_id) SELECT user_id, ? FROM user_courts WHERE court_id = ?').bind(target.id, c.id),
      env.DB.prepare('DELETE FROM user_courts WHERE court_id = ?').bind(c.id),
      env.DB.prepare('UPDATE venue_external SET court_id = ? WHERE court_id = ?').bind(target.id, c.id),
      env.DB.prepare('UPDATE venue_reports SET court_id = ? WHERE court_id = ? AND NOT EXISTS (SELECT 1 FROM venue_reports x WHERE x.court_id = ? AND x.reporter_id = venue_reports.reporter_id AND x.field = venue_reports.field)').bind(target.id, c.id, target.id),
      env.DB.prepare('DELETE FROM venue_communities WHERE court_id = ?').bind(c.id),
      env.DB.prepare(`UPDATE courts SET status = 'rejected', merged_into = ?, updated_at = ? WHERE id = ?`).bind(target.id, t, c.id),
      env.DB.prepare(`UPDATE courts SET aliases = trim(aliases || char(10) || ?, char(10)), search_lc = search_lc || ' ' || lower(?), updated_at = ? WHERE id = ? AND lower(name) != lower(?)`).bind(c.name, c.name, t, target.id, c.name),
    ]);
    await ensureCommunity(env, target.id, uid);
    return json({ ok: true });
  }
  if (am[2] === '/remove-member' && m === 'POST') {
    const name = String(((await readJson(req)) as { username?: unknown }).username ?? '').trim().toLowerCase();
    await env.DB.prepare(`UPDATE conversation_members SET state = 'removed', updated_at = ? WHERE conversation_id = (SELECT conversation_id FROM venue_communities WHERE court_id = ?)
        AND user_id = (SELECT id FROM users WHERE username_lc = ?)`).bind(t, c.id, name).run();
    return json({ ok: true });
  }
  throw new HttpError(404, 'not_found');
}
