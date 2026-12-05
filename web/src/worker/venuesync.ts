// Scheduled venue discovery. The only code in the Worker that calls a discovery provider.
//
// A run walks a fixed search plan (regions and cities of Israel) a few requests per cron tick, keeps its
// checkpoint in D1, backs off on provider errors and stops at its request cap. What it finds never becomes
// a venue by itself: a result either matches a venue already in the directory (by a stored provider id, or
// by name and place), or it waits in the review queue. Nothing is hidden or removed because a search did
// not return it.
//
// Google Places API (New): only place ids are requested and stored (field mask `places.id,nextPageToken`),
// which is the one Places field Google's terms allow to keep, and the SKU without a per-request charge.
// Names, addresses and phone numbers are never requested, so none can leak into the directory.
// OpenStreetMap (Overpass): names and contact tags are ODbL data; they are stored with source = "osm".
import type { Env } from './env';
import { logSafe, newId, now } from './lib';

type Provider = 'osm' | 'google';
const BATCH = 4;                       // provider requests per tick
const PAGE_SIZE = 20, MAX_PAGES = 3;   // Text Search (New) returns at most 60 results per search
// Public Overpass instances. A failed request moves the run to the next one (any single instance is often down).
const OVERPASS = ['https://overpass-api.de/api/interpreter', 'https://overpass.openstreetmap.fr/api/interpreter', 'https://overpass.kumi.systems/api/interpreter', 'https://overpass.private.coffee/api/interpreter'];
const PLACES = 'https://places.googleapis.com/v1/places:searchText';
const UA = 'VolleyAlley-venue-directory/1 (+https://my-padel-coach.naorlad98.workers.dev)';

interface Area { key: string; box: [number, number, number, number] } // south, west, north, east
/** Regions for OpenStreetMap: together they cover the country. */
export const REGIONS: Area[] = [
  { key: 'north', box: [32.75, 34.9, 33.35, 35.9] }, { key: 'haifa-carmel', box: [32.4, 34.85, 32.9, 35.25] },
  { key: 'sharon', box: [32.1, 34.75, 32.45, 35.1] }, { key: 'tel-aviv-center', box: [31.9, 34.7, 32.15, 35.0] },
  { key: 'jerusalem-shfela', box: [31.55, 34.6, 31.95, 35.3] }, { key: 'south', box: [30.9, 34.2, 31.6, 35.5] },
  { key: 'negev-eilat', box: [29.45, 34.25, 30.9, 35.5] },
];
/** Smaller boxes for Google, where one search returns at most 60 results. */
export const CITY_AREAS: Area[] = [
  { key: 'tel-aviv', box: [32.03, 34.74, 32.15, 34.86] }, { key: 'ramat-gan-petah-tikva', box: [32.03, 34.8, 32.13, 34.93] },
  { key: 'herzliya-raanana', box: [32.13, 34.77, 32.22, 34.92] }, { key: 'netanya', box: [32.22, 34.82, 32.38, 34.95] },
  { key: 'hadera-caesarea', box: [32.38, 34.86, 32.56, 35.02] }, { key: 'haifa-krayot', box: [32.74, 34.95, 32.9, 35.15] },
  { key: 'galilee-west', box: [32.9, 35.05, 33.1, 35.35] }, { key: 'galilee-east', box: [32.65, 35.3, 33.3, 35.9] },
  { key: 'jezreel', box: [32.5, 35.05, 32.75, 35.5] }, { key: 'rishon-holon', box: [31.93, 34.72, 32.04, 34.86] },
  { key: 'rehovot-ness-ziona', box: [31.85, 34.72, 31.95, 34.9] }, { key: 'modiin-shoham', box: [31.85, 34.9, 32.03, 35.08] },
  { key: 'jerusalem', box: [31.7, 35.1, 31.88, 35.3] }, { key: 'ashdod-ashkelon', box: [31.6, 34.5, 31.86, 34.75] },
  { key: 'beer-sheva', box: [31.18, 34.7, 31.35, 34.9] }, { key: 'negev', box: [30.5, 34.3, 31.2, 35.4] }, { key: 'eilat', box: [29.48, 34.88, 29.62, 35.02] },
];
const GOOGLE_QUERIES = ['פאדל', 'padel court'];
const googlePlan = () => CITY_AREAS.flatMap((a) => GOOGLE_QUERIES.map((q) => ({ area: a, query: q })));

interface RunRow {
  id: string; provider: Provider; trigger: string; status: 'running' | 'done' | 'capped' | 'failed'; step: number; page_token: string | null; requests: number; request_cap: number;
  results: number; matched: number; candidates: number; failures: number; next_at: number; error: string | null; started_at: number; heartbeat_at: number; finished_at: number | null;
}
type TestEnv = Env & { OVERPASS_URL?: string; PLACES_URL?: string };

const setting = async (env: Env, key: string) => (await env.DB.prepare('SELECT value FROM app_settings WHERE key = ?').bind(key).first<{ value: string }>())?.value ?? null;
const putSetting = (env: Env, key: string, value: string) =>
  env.DB.prepare('INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at').bind(key, value, now()).run();

export async function setSyncSettings(env: Env, s: { intervalDays?: 7 | 14 | 30; osm?: boolean; google?: boolean }) {
  if (s.intervalDays) await putSetting(env, 'venue_sync_days', String(s.intervalDays));
  if (s.osm !== undefined) await putSetting(env, 'venue_sync_osm', s.osm ? 'on' : 'off');
  if (s.google !== undefined) await putSetting(env, 'venue_sync_google', s.google ? 'on' : 'off');
}

async function config(env: Env) {
  const days = Number(await setting(env, 'venue_sync_days'));
  const osmSetting = await setting(env, 'venue_sync_osm'), googleSetting = await setting(env, 'venue_sync_google');
  const googleKey = !!env.GOOGLE_PLACES_API_KEY;
  return {
    intervalDays: days === 7 || days === 30 ? days : 14,
    requestCap: Math.max(1, Math.min(500, Number(env.VENUE_SYNC_REQUEST_CAP) || 120)),
    osm: env.VENUE_SYNC_OSM !== 'off' && osmSetting !== 'off',
    // Google needs three things: a key, the deployment switch, and the admin's setting
    google: googleKey && env.VENUE_SYNC_GOOGLE === 'on' && googleSetting !== 'off',
    googleKey, googleSwitch: env.VENUE_SYNC_GOOGLE === 'on',
  };
}

export async function syncStatus(env: Env) {
  const cfg = await config(env);
  const runs = (await env.DB.prepare('SELECT id, provider, trigger, status, step, requests, request_cap, results, matched, candidates, failures, error, started_at, finished_at FROM venue_sync_runs ORDER BY started_at DESC LIMIT 10').all()).results ?? [];
  const areas = (await env.DB.prepare('SELECT provider, area, query, results, capped, searched_at FROM venue_sync_areas ORDER BY provider, area, query').all<{ provider: string; area: string; query: string; results: number; capped: number; searched_at: number }>()).results ?? [];
  const planned = { osm: REGIONS.map((r) => r.key), google: googlePlan().map((x) => `${x.area.key}|${x.query}`) };
  const done = new Set(areas.map((a) => `${a.provider}:${a.area}${a.provider === 'google' ? `|${a.query}` : ''}`));
  return {
    ...cfg, runs, areas,
    // what a provider's plan contains that no run has searched yet, and searches that hit the provider's result limit
    gaps: { osm: planned.osm.filter((k) => !done.has(`osm:${k}`)), google: planned.google.filter((k) => !done.has(`google:${k}`)), capped: areas.filter((a) => a.capped).map((a) => `${a.provider}:${a.area}`) },
  };
}

// ---- matching ----------------------------------------------------------------------------------------
import { cleanPhone, cleanUrl, distM, matchVenue, normName, parseOverpass, type Found, type Known } from '../shared/venuematch';
export { distM, matchVenue, normName, parseOverpass };
export type { Found };

async function absorb(env: Env, provider: Provider, found: Found[], run: RunRow, where: { area: string; query: string }) {
  const t = now();
  let matched = 0, candidates = 0;
  const known = (await env.DB.prepare(`SELECT id, name, name_he, name_en, aliases, city, lat, lng, status FROM courts WHERE status IN ('active', 'suggested')`).all<Known>()).results ?? [];
  for (const f of found) {
    // 1. the provider id is already tied to a venue (also a rejected or merged one: it is not proposed again)
    const ext = await env.DB.prepare('SELECT e.court_id, c.merged_into FROM venue_external e JOIN courts c ON c.id = e.court_id WHERE e.provider = ? AND e.external_id = ?').bind(provider, f.externalId).first<{ court_id: string; merged_into: string | null }>();
    if (ext) { await env.DB.prepare('UPDATE venue_external SET last_seen_at = ? WHERE provider = ? AND external_id = ?').bind(t, provider, f.externalId).run(); matched++; continue; }
    const link = (courtId: string) => env.DB.prepare('INSERT INTO venue_external (provider, external_id, court_id, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (provider, external_id) DO NOTHING').bind(provider, f.externalId, courtId, t, t);
    // 2. a provider that gives a name and a place can be compared with the directory (a changed provider id lands here too)
    const m = f.name ? matchVenue(f, known) : { kind: 'new' as const };
    if (m.kind === 'same') { await link(m.id!).run(); matched++; continue; }
    // 3. a candidate for review; one row per provider id, however often the run is repeated
    const id = newId('c_');
    const name = f.name ?? 'מועמד לבדיקה';
    const evidence = { provider, externalId: f.externalId, area: where.area, query: where.query, possibleDuplicateOf: m.kind === 'maybe' ? m.id : null };
    const details: Record<string, { source: string; verifiedAt: null }> = {};
    if (provider === 'osm') for (const [k, v] of Object.entries({ address: f.address, phone: f.phone, website: f.website, location: f.lat != null && f.lng != null ? 1 : null })) if (v) details[k] = { source: 'osm', verifiedAt: null };
    await env.DB.batch([
      env.DB.prepare(`INSERT INTO courts (id, name, name_he, name_en, city, status, created_at, source, search_lc, address, lat, lng, phone, website, details_json, evidence_json, updated_at)
          VALUES (?, ?, ?, ?, ?, 'suggested', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id, name, f.nameHe ?? null, f.nameEn ?? null, f.city ?? null, t, provider, [name, f.nameHe, f.nameEn, f.city].filter(Boolean).join(' ').toLowerCase(),
          f.address ?? null, f.lat ?? null, f.lng ?? null, f.phone ?? null, f.website ?? null, JSON.stringify(details), JSON.stringify(evidence), t),
      link(id),
    ]);
    known.push({ id, name, name_he: f.nameHe ?? null, name_en: f.nameEn ?? null, aliases: '', city: f.city ?? null, lat: f.lat ?? null, lng: f.lng ?? null, status: 'suggested' });
    candidates++;
  }
  await env.DB.prepare('UPDATE venue_sync_runs SET results = results + ?, matched = matched + ?, candidates = candidates + ? WHERE id = ?').bind(found.length, matched, candidates, run.id).run();
}

// ---- providers ---------------------------------------------------------------------------------------
class ProviderError extends Error { constructor(public status: number) { super(`provider_${status}`); } }

/** One provider request. Every outbound discovery call of the Worker goes through here. */
async function providerFetch(url: string, init: RequestInit): Promise<any> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 55_000); // a public Overpass instance under load answers in 20 to 40 seconds
  try {
    const r = await fetch(url, { ...init, signal: ctrl.signal });
    if (!r.ok) throw new ProviderError(r.status);
    const text = await r.text();
    // an instance whose database is down answers 200 with an HTML error page
    try { return JSON.parse(text); } catch { throw new ProviderError(502); }
  } finally { clearTimeout(timer); }
}

async function stepOsm(env: TestEnv, run: RunRow): Promise<'more' | 'finished'> {
  const area = REGIONS[run.step];
  if (!area) return 'finished';
  const [s, w, n, e] = area.box;
  const q = `[out:json][timeout:25];(nwr["sport"~"(^|;)padel($|;)"](${s},${w},${n},${e});nwr["leisure"="sports_centre"]["name"~"padel|פאדל",i](${s},${w},${n},${e}););out center tags 300;`;
  const data = await providerFetch(env.OVERPASS_URL ?? OVERPASS[run.failures % OVERPASS.length], { method: 'POST', body: `data=${encodeURIComponent(q)}`, headers: { 'content-type': 'application/x-www-form-urlencoded', 'user-agent': UA } });
  const { found, unnamed } = parseOverpass(data);
  await absorb(env, 'osm', found, run, { area: area.key, query: 'sport=padel' });
  await recordArea(env, run, area.key, 'sport=padel', found.length + unnamed, (data.elements?.length ?? 0) >= 300);
  await env.DB.prepare('UPDATE venue_sync_runs SET step = step + 1, page_token = NULL, requests = requests + 1 WHERE id = ?').bind(run.id).run();
  return run.step + 1 >= REGIONS.length ? 'finished' : 'more';
}

async function stepGoogle(env: TestEnv, run: RunRow): Promise<'more' | 'finished'> {
  const plan = googlePlan();
  const item = plan[run.step];
  if (!item) return 'finished';
  const [s, w, n, e] = item.area.box;
  const [pageNo, token] = run.page_token ? [Number(run.page_token.split('|')[0]), run.page_token.slice(run.page_token.indexOf('|') + 1)] : [0, null];
  const body: Record<string, unknown> = {
    textQuery: item.query, languageCode: 'he', regionCode: 'IL', pageSize: PAGE_SIZE,
    locationRestriction: { rectangle: { low: { latitude: s, longitude: w }, high: { latitude: n, longitude: e } } },
  };
  if (token) body.pageToken = token;
  const data = await providerFetch(env.PLACES_URL ?? PLACES, {
    method: 'POST', body: JSON.stringify(body),
    // ids only: the one field that may be stored, and no name or address ever enters the Worker
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GOOGLE_PLACES_API_KEY!, 'x-goog-fieldmask': 'places.id,nextPageToken' },
  }) as { places?: { id?: string }[]; nextPageToken?: string };
  const ids = (data.places ?? []).map((x) => x.id).filter((x): x is string => typeof x === 'string' && /^[\w-]{10,300}$/.test(x));
  await absorb(env, 'google', ids.map((id) => ({ externalId: id, name: null })), run, { area: item.area.key, query: item.query });
  const more = !!data.nextPageToken && pageNo + 1 < MAX_PAGES;
  // a full last page means the provider had more than it returns for one search: the area needs a finer search
  await recordArea(env, run, item.area.key, item.query, ids.length, !!data.nextPageToken && !more, pageNo > 0);
  if (more) await env.DB.prepare('UPDATE venue_sync_runs SET page_token = ?, requests = requests + 1 WHERE id = ?').bind(`${pageNo + 1}|${data.nextPageToken}`, run.id).run();
  else await env.DB.prepare('UPDATE venue_sync_runs SET step = step + 1, page_token = NULL, requests = requests + 1 WHERE id = ?').bind(run.id).run();
  return !more && run.step + 1 >= plan.length ? 'finished' : 'more';
}

const recordArea = (env: Env, run: RunRow, area: string, query: string, results: number, capped: boolean, add = false) =>
  env.DB.prepare(`INSERT INTO venue_sync_areas (provider, area, query, run_id, results, capped, searched_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
      ON CONFLICT (provider, area, query) DO UPDATE SET results = CASE WHEN ?8 = 1 AND venue_sync_areas.run_id = ?4 THEN venue_sync_areas.results + ?5 ELSE ?5 END, capped = ?6, run_id = ?4, searched_at = ?7`)
    .bind(run.provider, area, query, run.id, results, capped ? 1 : 0, now(), add ? 1 : 0).run();

/** Continue (or start) the discovery runs. Returns what it did, for the manual trigger. */
export async function runVenueSync(env: Env, trigger: 'cron' | 'manual', only?: Provider): Promise<Record<string, string>> {
  const cfg = await config(env);
  const out: Record<string, string> = {};
  for (const provider of ['osm', 'google'] as Provider[]) {
    if (only && only !== provider) continue;
    if (!cfg[provider]) { out[provider] = provider === 'google' && !cfg.googleKey ? 'no_key' : 'disabled'; continue; }
    const t = now();
    let run = await env.DB.prepare(`SELECT * FROM venue_sync_runs WHERE provider = ? AND status = 'running' ORDER BY started_at DESC LIMIT 1`).bind(provider).first<RunRow>();
    if (!run) {
      const last = await env.DB.prepare('SELECT MAX(started_at) AS at FROM venue_sync_runs WHERE provider = ?').bind(provider).first<{ at: number | null }>();
      if (trigger === 'cron' && last?.at && t - last.at < cfg.intervalDays * 24 * 3600_000) { out[provider] = 'not_due'; continue; }
      const id = newId('vs_');
      // two triggers at the same moment: the statement itself refuses a second running run of this provider
      const r = await env.DB.prepare(`INSERT INTO venue_sync_runs (id, provider, trigger, status, request_cap, started_at, heartbeat_at) SELECT ?1, ?2, ?3, 'running', ?4, ?5, 0
          WHERE NOT EXISTS (SELECT 1 FROM venue_sync_runs WHERE provider = ?2 AND status = 'running')`).bind(id, provider, trigger, cfg.requestCap, t).run();
      if (!r.meta.changes) { out[provider] = 'already_running'; continue; }
      run = (await env.DB.prepare('SELECT * FROM venue_sync_runs WHERE id = ?').bind(id).first<RunRow>())!;
    }
    // the schedule waits out a pause after a provider error; an admin's own trigger tries again now (still inside the cap)
    if (trigger === 'cron' && run.next_at > t) { out[provider] = 'backing_off'; continue; }
    // one worker at a time: whoever moves the heartbeat owns the next batch
    const claim = await env.DB.prepare('UPDATE venue_sync_runs SET heartbeat_at = ?1 WHERE id = ?2 AND status = \'running\' AND heartbeat_at < ?3').bind(t, run.id, t - 90_000).run();
    if (!claim.meta.changes) { out[provider] = 'busy'; continue; }
    out[provider] = 'advanced';
    try {
      for (let i = 0; i < BATCH; i++) {
        run = (await env.DB.prepare('SELECT * FROM venue_sync_runs WHERE id = ?').bind(run.id).first<RunRow>())!;
        if (run.requests >= run.request_cap) {
          await env.DB.prepare(`UPDATE venue_sync_runs SET status = 'capped', finished_at = ? WHERE id = ?`).bind(now(), run.id).run();
          out[provider] = 'capped';
          break;
        }
        const r = provider === 'osm' ? await stepOsm(env, run) : await stepGoogle(env, run);
        if (r === 'finished') {
          await env.DB.prepare(`UPDATE venue_sync_runs SET status = 'done', finished_at = ? WHERE id = ?`).bind(now(), run.id).run();
          out[provider] = 'done';
          break;
        }
      }
      await env.DB.prepare(`UPDATE venue_sync_runs SET failures = 0, error = NULL, heartbeat_at = 0 WHERE id = ? AND status = 'running'`).bind(run.id).run();
    } catch (e) {
      // the checkpoint stays where it was: the same search is tried again later, with a growing pause, a limited number of times
      const failures = run.failures + 1;
      const code = e instanceof ProviderError ? `http_${e.status}` : e instanceof Error && e.name === 'AbortError' ? 'timeout' : 'unreachable';
      const fatal = failures >= 5 || (e instanceof ProviderError && (e.status === 400 || e.status === 401 || e.status === 403));
      await env.DB.prepare(`UPDATE venue_sync_runs SET failures = ?, error = ?, requests = requests + 1, next_at = ?, heartbeat_at = 0, status = ?, finished_at = ? WHERE id = ?`)
        .bind(failures, code, now() + Math.min(6 * 3600_000, 5 * 60_000 * 2 ** failures), fatal ? 'failed' : 'running', fatal ? now() : null, run.id).run();
      logSafe('venuesync.error', { provider, code, failures });
      out[provider] = fatal ? 'failed' : 'will_retry';
    }
  }
  return out;
}
