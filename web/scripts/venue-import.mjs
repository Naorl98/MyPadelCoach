// Applies a reviewed decisions file to the venue directory. Safe to run again: every statement is an update, an
// "insert or ignore", or guarded by "not exists", and a community's conversation id is derived from its venue id,
// so a second run changes no id and creates no duplicate. Messages, members, proposals, favourites and feed tags
// are never deleted; a duplicate's references move to the venue it is merged into.
//   node scripts/venue-import.mjs data/venue-decisions-2026-12.json --local | --remote [--dry]
// The file holds venue facts from first-party sources. Provider place ids are used for matching only.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const [file, ...flags] = process.argv.slice(2);
const remote = flags.includes('--remote'), dry = flags.includes('--dry');
if (!file || (!remote && !flags.includes('--local'))) { console.error('usage: node scripts/venue-import.mjs FILE --local|--remote [--dry]'); process.exit(2); }
const { decidedAt: T, decisions } = JSON.parse(readFileSync(file, 'utf8'));

const q = (v) => (v === null || v === undefined ? 'NULL' : typeof v === 'number' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);
const convId = (courtId) => 't_' + BigInt('0x' + createHash('sha256').update('venue-community:' + courtId).digest('hex')).toString(36).slice(0, 20);
const searchKey = (v) => [v.name, v.nameHe, v.nameEn, (v.aliases ?? []).join('\n'), v.city].filter(Boolean).join(' ').toLowerCase().replace(/\s+/g, ' ').slice(0, 600);
// communities need a creator: whoever owns the communities that already exist, otherwise the oldest account. Never a throwaway account.
const OWNER = '(SELECT COALESCE((SELECT c.created_by FROM venue_communities vc JOIN conversations c ON c.id = vc.conversation_id ORDER BY vc.created_at LIMIT 1), (SELECT id FROM users ORDER BY created_at LIMIT 1)))';
const sql = [];
const bookingUses = {}; for (const d of decisions) if (d.venue?.bookingUrl) bookingUses[d.venue.bookingUrl] = (bookingUses[d.venue.bookingUrl] ?? 0) + 1;
const review = (d) => `evidence_json = json_patch(IFNULL(evidence_json, '{}'), ${q(JSON.stringify({ review: { status: d.status, reason: d.reason ?? null, note: d.note || null, sources: d.sources ?? [], decidedAt: T, into: d.into ?? null } }))})`;
// a candidate row and its provider id exist in production already; elsewhere (a fresh or local database) they are created
const ensureRow = (d, name) => {
  sql.push(`INSERT OR IGNORE INTO courts (id, name, status, created_at, source, search_lc, updated_at) VALUES (${q(d.court)}, ${q(name)}, 'suggested', ${T}, ${q(d.provider)}, ${q(name.toLowerCase())}, ${T});`);
  if (d.externalId) sql.push(`INSERT OR IGNORE INTO venue_external (provider, external_id, court_id, first_seen_at, last_seen_at) VALUES (${q(d.provider)}, ${q(d.externalId)}, ${q(d.court)}, ${T}, ${T});`);
};
const applyVenue = (id, v, d) => {
  const det = {};
  const mark = (f, value, source = 'venue') => { if (value !== null && value !== undefined && value !== '') det[f] = { source, verifiedAt: T }; };
  mark('address', v.address); mark('phone', v.phone); mark('website', v.website); mark('booking_url', v.bookingUrl); mark('booking_app_url', v.bookingAppUrl);
  if (det.booking_url && bookingUses[v.bookingUrl] > 1) det.booking_url.shared = true; // a chain's booking system: the member picks the branch there
  if (v.lat !== null && v.lng !== null) mark('location', 1, 'osm');
  // coordinates a record already has from OpenStreetMap stay when the decision brings none
  const keepLoc = v.lat === null || v.lng === null;
  sql.push(`UPDATE courts SET name = ${q(v.name)}, name_he = ${q(v.nameHe)}, name_en = ${q(v.nameEn)}, aliases = ${q((v.aliases ?? []).join('\n'))}, city = ${q(v.city)}, courts_n = ${q(v.courtsN)},
  address = ${q(v.address)}, phone = ${q(v.phone)}, website = ${q(v.website)}, booking_url = ${q(v.bookingUrl)}, booking_app_url = ${q(v.bookingAppUrl)},
  ${keepLoc ? '' : `lat = ${q(v.lat)}, lng = ${q(v.lng)},`}
  details_json = ${keepLoc ? `json_patch(${q(JSON.stringify(det))}, CASE WHEN lat IS NOT NULL AND lng IS NOT NULL THEN json_object('location', json_object('source', 'osm', 'verifiedAt', ${T})) ELSE '{}' END)` : q(JSON.stringify(det))},
  search_lc = ${q(searchKey(v))}, status = 'active', merged_into = NULL, verified_at = IFNULL(verified_at, ${T}), ${review(d)}, updated_at = ${T}
  WHERE id = ${q(id)};`);
  // one community per venue, created once; its title follows the venue's name
  sql.push(`INSERT INTO conversations (id, kind, title, created_by, created_at, last_message_at) SELECT ${q(convId(id))}, 'group', ${q(v.name)}, ${OWNER}, ${T}, ${T}
  WHERE NOT EXISTS (SELECT 1 FROM venue_communities WHERE court_id = ${q(id)}) AND NOT EXISTS (SELECT 1 FROM conversations WHERE id = ${q(convId(id))});`);
  sql.push(`INSERT OR IGNORE INTO venue_communities (court_id, conversation_id, created_at) VALUES (${q(id)}, ${q(convId(id))}, ${T});`);
  sql.push(`UPDATE conversations SET title = ${q(v.name)} WHERE id = (SELECT conversation_id FROM venue_communities WHERE court_id = ${q(id)});`);
};
const mergeInto = (d, into) => {
  const a = q(d.court), b = q(into);
  sql.push(`UPDATE posts SET court_id = ${b} WHERE court_id = ${a};`, `UPDATE games SET court_id = ${b} WHERE court_id = ${a};`,
    `INSERT OR IGNORE INTO user_courts (user_id, court_id) SELECT user_id, ${b} FROM user_courts WHERE court_id = ${a};`, `DELETE FROM user_courts WHERE court_id = ${a};`,
    `UPDATE venue_external SET court_id = ${b} WHERE court_id = ${a};`,
    `UPDATE courts SET status = 'rejected', merged_into = ${b}, ${review(d)}, updated_at = ${T} WHERE id = ${a} AND id != ${b};`);
};

const byStatus = {};
// venues first, so that a duplicate always has a verified target to move to
const order = { verified: 0, matched: 1, duplicate: 2, non_padel: 3, closed: 3, unresolved: 4 };
for (const d of [...decisions].sort((x, y) => order[x.status] - order[y.status])) {
  byStatus[d.status] = (byStatus[d.status] ?? 0) + 1;
  ensureRow(d, d.venue?.name ?? 'candidate');
  if (d.status === 'verified') applyVenue(d.court, d.venue, d);
  else if (d.status === 'matched') { ensureRow({ court: d.into, provider: 'first_party' }, d.venue.name); applyVenue(d.into, d.venue, d); mergeInto(d, d.into); }
  else if (d.status === 'duplicate') mergeInto(d, d.into);
  else if (d.status === 'non_padel' || d.status === 'closed') sql.push(`UPDATE courts SET status = 'rejected', ${review(d)}, updated_at = ${T} WHERE id = ${q(d.court)} AND status != 'active';`);
  else if (d.status === 'unresolved') sql.push(`UPDATE courts SET ${review(d)}, updated_at = ${T} WHERE id = ${q(d.court)} AND status = 'suggested';`);
  else throw new Error('unknown status ' + d.status);
}
mkdirSync('../lab/out', { recursive: true });
const out = '../lab/out/venue-import.sql'; // outside Git
writeFileSync(out, sql.join('\n') + '\n');
console.log(`${decisions.length} decisions`, JSON.stringify(byStatus), `-> ${sql.length} statements in ${out}`);
if (dry) process.exit(0);
const res = execFileSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'd1', 'execute', 'my-padel-coach', ...(remote ? ['--env', 'production', '--remote'] : ['--local']), '--file', out], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
console.log(res.split('\n').filter((l) => /Executed|rows|error/i.test(l)).slice(0, 4).join('\n'));
