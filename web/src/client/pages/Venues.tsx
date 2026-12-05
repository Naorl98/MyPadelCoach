// "קהילות מגרשים": the venue directory, a venue's page, the venue card inside its community chat, and the review page.
// Everything here reads the app's own server. Booking, calling and navigating are plain links built from stored details.
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { api, Court, Venue, VenueAdmin, VenueCandidate, VenueCommunity, VenueDetailKey, VenueIn, VenueListItem, VenueReportField } from '../api';
import { fill, useT } from '../i18n';
import { errText, useMe } from '../me';
import { useX } from '../strings';
import { formatPhone, venueNavLinks } from '../../shared/venue';

const go = (hash: string) => { location.hash = hash; };
type X = ReturnType<typeof useX>;
const membersText = (x: X, n: number) => (n === 0 ? x.venue.member0 : n === 1 ? x.venue.member1 : fill(x.venue.members, { n }));
const gamesText = (x: X, n: number) => (n === 1 ? x.venue.openGame1 : fill(x.venue.openGames, { n }));
const isApple = () => /iPhone|iPad|iPod|Macintosh/.test(navigator.userAgent);
const isPhone = () => /iPhone|iPad|iPod|Android/.test(navigator.userAgent);
const day = (ms: number) => new Date(ms).toLocaleDateString(document.documentElement.lang === 'en' ? 'en-GB' : 'he-IL', { day: 'numeric', month: 'numeric', year: 'numeric' });

/** Booking, calling, navigating. A button exists only when its destination was verified. */
export function VenueActions({ venue, onPropose }: { venue: Venue; onPropose?: () => void }) {
  const x = useX();
  const v = x.venue;
  const [nav, setNav] = useState(false);
  const links = venueNavLinks(venue);
  // on a phone the booking app is tried first; if nothing took over the screen, the web page opens instead
  const book = (e: React.MouseEvent) => {
    if (!venue.bookingAppUrl || !venue.bookingUrl || !isPhone()) return;
    e.preventDefault();
    const web = venue.bookingUrl;
    const timer = window.setTimeout(() => { if (document.visibilityState === 'visible') location.assign(web); }, 1400);
    document.addEventListener('visibilitychange', () => clearTimeout(timer), { once: true });
    location.assign(venue.bookingAppUrl);
  };
  if (!venue.booking && !venue.phoneHref && !links && !onPropose) return null;
  return (
    <div className="stack tight">
      <div className="row vactions">
        {venue.booking === 'book' && venue.bookingUrl && <a className="btn primary small" href={venue.bookingUrl} target="_blank" rel="noopener noreferrer" onClick={book}>{v.book}</a>}
        {venue.booking === 'site' && venue.website && <a className="btn small" href={venue.website} target="_blank" rel="noopener noreferrer">{v.site}</a>}
        {venue.phoneHref && <a className="btn small" href={venue.phoneHref}>{v.call}</a>}
        {links && <button type="button" className="btn small" aria-expanded={nav} onClick={() => setNav(!nav)}>{v.navigate}</button>}
        {onPropose && <button type="button" className="btn small" onClick={onPropose}>{v.propose}</button>}
      </div>
      {venue.booking === 'book' && venue.details.booking_url?.shared && <p className="muted small">{v.sharedBooking}</p>}
      {nav && links && (
        <div className="row vactions" role="group" aria-label={v.navigate}>
          <a className="btn small" href={links.google} target="_blank" rel="noopener noreferrer">{v.navWith.google}</a>
          <a className="btn small" href={links.waze} target="_blank" rel="noopener noreferrer">{v.navWith.waze}</a>
          {isApple() && <a className="btn small" href={links.apple} target="_blank" rel="noopener noreferrer">{v.navWith.apple}</a>}
          <a className="btn small" href={links.web} target="_blank" rel="noopener noreferrer">{v.navWith.web}</a>
        </div>
      )}
    </div>
  );
}

function Proof({ venue, k }: { venue: Venue; k: VenueDetailKey }) {
  const x = useX();
  const d = venue.details[k];
  if (!d) return null;
  return <small className="muted block">{x.venue.source[d.source] ?? d.source}{d.verifiedAt ? ` · ${fill(x.venue.verifiedOn, { date: day(d.verifiedAt) })}` : ''}</small>;
}

export function VenueDetails({ venue }: { venue: Venue }) {
  const x = useX();
  const v = x.venue;
  const any = venue.description || venue.courtsN || venue.address || venue.phone || venue.website || venue.bookingUrl || venue.location;
  return (
    <div className="stack tight vdetails">
      {venue.description && <p dir="auto">{venue.description}</p>}
      {!any && <p className="muted">{v.noDetails}</p>}
      <dl className="vdl">
        {venue.courtsN ? <><dt>{fill(v.courts, { n: venue.courtsN })}</dt><dd /></> : null}
        {venue.address && <><dt>{v.address}</dt><dd><span dir="auto">{venue.address}</span><Proof venue={venue} k="address" /></dd></>}
        {venue.phone && <><dt>{v.phone}</dt><dd><a href={venue.phoneHref ?? undefined} dir="ltr">{formatPhone(venue.phone)}</a><Proof venue={venue} k="phone" /></dd></>}
        {venue.bookingUrl && <><dt>{v.booking}</dt><dd><a href={venue.bookingUrl} target="_blank" rel="noopener noreferrer" dir="ltr">{new URL(venue.bookingUrl).hostname}</a><Proof venue={venue} k="booking_url" /></dd></>}
        {venue.website && <><dt>{v.website}</dt><dd><a href={venue.website} target="_blank" rel="noopener noreferrer" dir="ltr">{new URL(venue.website).hostname}</a><Proof venue={venue} k="website" /></dd></>}
        {venue.location && <><dt>{v.location}</dt><dd><Proof venue={venue} k="location" /></dd></>}
      </dl>
      {venue.attribution === 'osm' && <p className="muted small" dir="ltr">{v.osm}</p>}
    </div>
  );
}

const REPORT_FIELDS: VenueReportField[] = ['phone', 'address', 'booking', 'website', 'closed', 'other'];
export function VenueReport({ venueId }: { venueId: string }) {
  const t = useT();
  const x = useX();
  const v = x.venue;
  const [open, setOpen] = useState(false);
  const [field, setField] = useState<VenueReportField>('phone');
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.venueReport(venueId, field, note.trim() || undefined); setMsg({ ok: true, text: v.reportThanks }); setOpen(false); setNote(''); } catch (e2) { setMsg({ ok: false, text: errText(e2, v.errors, t.errors) }); }
  };
  return (
    <>
      <button type="button" className="link start" aria-expanded={open} onClick={() => { setOpen(!open); setMsg(null); }}>{v.report}</button>
      {open && (
        <form className="stack tight" onSubmit={send}>
          <div className="chips" role="radiogroup" aria-label={v.report}>
            {REPORT_FIELDS.map((f) => <label key={f} className={`chip ${field === f ? 'on' : ''}`}><input type="radio" name="vrf" checked={field === f} onChange={() => setField(f)} />{v.reportField[f]}</label>)}
          </div>
          <label className="field"><span>{v.reportNote}</span><input dir="auto" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <button className="btn small primary start">{v.reportSend}</button>
        </form>
      )}
      {msg && <p className={`notice ${msg.ok ? '' : 'error'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
    </>
  );
}

/** Pinned at the top of a community chat: where this is, and what can be done about it. */
export function VenueCard({ venue, muted, onChanged, onLeft, onPropose }: { venue: Venue; muted: boolean; onChanged: () => void; onLeft: () => void; onPropose?: () => void }) {
  const t = useT();
  const x = useX();
  const v = x.venue;
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const act = (f: () => Promise<unknown>, then: () => void) => f().then(then).catch((e) => setErr(errText(e, v.errors, t.errors)));
  return (
    <section className={`venuecard ${venue.closed ? 'off' : ''}`} aria-label={v.details}>
      <div className="row between">
        <div className="grow">
          <b dir="auto">{venue.name}</b>{venue.closed && <span className="pill s-failed">{v.closed}</span>}{muted && <span className="pill quiet">{v.muted}</span>}
          <p className="muted small" dir="auto">{[venue.city, venue.address?.replace(new RegExp(`,?\\s*${venue.city ?? '\\u0000'}$`), '')].filter(Boolean).join(' · ')}</p>
        </div>
        <button type="button" className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? v.hideDetails : v.details}</button>
      </div>
      <VenueActions venue={venue} onPropose={venue.closed ? undefined : onPropose} />
      {onPropose && !venue.closed && <p className="muted small">{v.proposeHint}</p>}
      {open && (
        <>
          <VenueDetails venue={venue} />
          <VenueReport venueId={venue.id} />
          <div className="row">
            <button type="button" className="btn small" onClick={() => act(() => api.venueMute(venue.id, !muted), onChanged)}>{muted ? v.unmute : v.mute}</button>
            <button type="button" className="btn small danger" onClick={() => { if (confirm(v.leaveConfirm)) act(() => api.venueLeave(venue.id), onLeft); }}>{v.leave}</button>
          </div>
        </>
      )}
      {err && <p className="notice error" role="alert">{err}</p>}
    </section>
  );
}

function VenueRow({ v }: { v: VenueListItem }) {
  const x = useX();
  const c = v.community;
  return (
    <li>
      <a className="convrow" href={c.joined && c.id ? `#/chat/${c.id}` : `#/chat/venues/${v.id}`}>
        <span className="avatar sm grp venue" aria-hidden>{v.name.slice(0, 1)}</span>
        <span className="grow">
          <b dir="auto">{v.name}</b>
          <span className="muted small clip1" dir="auto">{[v.city, membersText(x, c.members), c.openGames > 0 ? gamesText(x, c.openGames) : ''].filter(Boolean).join(' · ')}</span>
        </span>
        {v.closed ? <span className="pill s-failed">{x.venue.closed}</span> : c.joined ? <span className="pill m-ok">{x.venue.joined}</span> : null}
        {c.unread > 0 && !c.muted && <span className="count" aria-label={fill(x.unread, { n: c.unread })}>{c.unread > 99 ? '99+' : c.unread}</span>}
      </a>
    </li>
  );
}

/** #/chat/venues */
export function VenuesHome() {
  const t = useT();
  const x = useX();
  const v = x.venue;
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [joined, setJoined] = useState(false);
  const [data, setData] = useState<{ venues: VenueListItem[]; cities: { city: string; n: number }[]; suggested: Court[]; isAdmin: boolean } | null>(null);
  const [err, setErr] = useState('');
  const load = useCallback(() => api.venues(q.trim(), city, joined).then((d) => { setData(d); setErr(''); }).catch((e) => setErr(errText(e, v.errors, t.errors))), [q, city, joined, v, t]);
  // the search waits for a pause in typing
  useEffect(() => { const timer = setTimeout(load, q ? 250 : 0); return () => clearTimeout(timer); }, [q, city, joined]);
  const [sName, setSName] = useState('');
  const [sCity, setSCity] = useState('');
  const [sNote, setSNote] = useState('');
  const [sMsg, setSMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const suggest = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api.venueSuggest(sName.trim(), sCity.trim() || undefined, sNote.trim() || undefined);
      setSMsg({ ok: true, text: r.existing ? v.suggestExists : v.suggestThanks });
      setSName(''); setSCity(''); setSNote('');
      load();
    } catch (e2) { setSMsg({ ok: false, text: errText(e2, v.errors, t.errors) }); }
  };
  return (
    <>
      <div className="row between"><h1>{v.title}</h1>{data?.isAdmin && <a className="btn small" href="#/chat/venues/admin">{v.admin.title}</a>}</div>
      <p className="muted">{v.lede}</p>
      <input type="search" dir="auto" aria-label={v.search} placeholder={v.search} maxLength={40} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="segs" role="group" aria-label={v.allCities}>
        <button className={`seg ${joined ? 'on' : ''}`} aria-pressed={joined} onClick={() => setJoined(!joined)}>{v.mine}</button>
        <button className={`seg ${!city ? 'on' : ''}`} aria-pressed={!city} onClick={() => setCity('')}>{v.allCities}</button>
        {data?.cities.map((c) => <button key={c.city} className={`seg ${city === c.city ? 'on' : ''}`} aria-pressed={city === c.city} onClick={() => setCity(city === c.city ? '' : c.city)}>{c.city}</button>)}
      </div>
      {err && <p className="notice error" role="alert">{err}</p>}
      {!data && !err && <p className="muted">{t.loading}</p>}
      {data && !data.venues.length && <p className="notice">{joined && !q && !city ? v.noneJoined : v.none}</p>}
      <ul className="convlist">{data?.venues.map((k) => <VenueRow key={k.id} v={k} />)}</ul>
      <details className="card">
        <summary>{v.suggest}</summary>
        <form className="stack" onSubmit={suggest}>
          <label className="field"><span>{v.suggestName}</span><input dir="auto" required minLength={2} maxLength={60} value={sName} onChange={(e) => setSName(e.target.value)} /></label>
          <label className="field"><span>{v.suggestCity}</span><input dir="auto" maxLength={40} value={sCity} onChange={(e) => setSCity(e.target.value)} /></label>
          <label className="field"><span>{v.suggestNote} <small className="muted">{x.game.optional}</small></span><input dir="auto" maxLength={200} value={sNote} onChange={(e) => setSNote(e.target.value)} /></label>
          <button className="btn primary start">{v.suggestSend}</button>
        </form>
      </details>
      {sMsg && <p className={`notice ${sMsg.ok ? '' : 'error'}`} role={sMsg.ok ? 'status' : 'alert'}>{sMsg.text}</p>}
      {!!data?.suggested.length && <section className="stack tight"><h2>{v.suggestedMine}</h2><ul className="plainlist small">{data.suggested.map((s) => <li key={s.id} dir="auto">{s.name}{s.city ? `, ${s.city}` : ''}</li>)}</ul></section>}
    </>
  );
}

/** #/chat/venues/<id>: what a member sees before joining. */
export function VenuePage({ id }: { id: string }) {
  const t = useT();
  const x = useX();
  const v = x.venue;
  const [venue, setVenue] = useState<(Venue & { community: VenueCommunity }) | null>(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.venue(id).then((d) => setVenue(d.venue)).catch((e) => setErr(errText(e, v.errors, t.errors))), [id, v, t]);
  useEffect(() => { load(); }, [id]);
  if (!venue) return err ? <p className="notice error" role="alert">{err}</p> : <p className="muted">{t.loading}</p>;
  const c = venue.community;
  const join = async () => {
    setBusy(true); setErr('');
    try { go(`/chat/${(await api.venueJoin(id)).conversationId}`); } catch (e) { setErr(errText(e, v.errors, t.errors)); setBusy(false); }
  };
  return (
    <>
      <h1 dir="auto">{venue.name}</h1>
      <p className="muted" dir="auto">{[venue.city, venue.nameHe && venue.nameHe !== venue.name ? venue.nameHe : null, venue.nameEn && venue.nameEn !== venue.name ? venue.nameEn : null].filter(Boolean).join(' · ')}{venue.closed && <span className="pill s-failed">{v.closed}</span>}</p>
      <section className="card stack">
        <VenueActions venue={venue} />
        <VenueDetails venue={venue} />
        <VenueReport venueId={venue.id} />
      </section>
      <section className="card stack">
        <p><b>{membersText(x, c.members)}</b>{c.openGames > 0 ? ` · ${gamesText(x, c.openGames)}` : ''}</p>
        {err && <p className="notice error" role="alert">{err}</p>}
        {c.joined && c.id
          ? <a className="btn primary big" href={`#/chat/${c.id}`}>{v.openChat}</a>
          : c.banned ? <p className="notice">{v.banned}</p>
            : venue.closed ? <p className="notice">{v.closedNote}</p>
              : <><button className="btn primary big" disabled={busy} onClick={join}>{v.join}</button><p className="muted small">{v.preJoin}</p></>}
      </section>
    </>
  );
}

// ---- review and maintenance (admins) -------------------------------------------------------------------
const FIELDS = ['name', 'nameHe', 'nameEn', 'aliases', 'city', 'description', 'address', 'lat', 'lng', 'phone', 'website', 'bookingUrl', 'bookingAppUrl', 'courtsN'] as const;
type FormState = Record<(typeof FIELDS)[number], string>;
const EMPTY: FormState = { name: '', nameHe: '', nameEn: '', aliases: '', city: '', description: '', address: '', lat: '', lng: '', phone: '', website: '', bookingUrl: '', bookingAppUrl: '', courtsN: '' };

/** Only what the admin changed is sent, so a field they did not touch keeps its own source and verification date. */
function diff(before: FormState, now: FormState): VenueIn {
  const out: Record<string, unknown> = {};
  for (const k of FIELDS) {
    if (before[k].trim() === now[k].trim()) continue;
    const val = now[k].trim();
    if (k === 'aliases') out.aliases = val ? val.split(',').map((s) => s.trim()).filter(Boolean) : [];
    else if (k === 'lat' || k === 'lng' || k === 'courtsN') out[k] = val ? Number(val) : null;
    else if (k === 'name') out.name = val;
    else out[k] = val || null;
  }
  // a place is one fact: both coordinates travel together
  if ('lat' in out || 'lng' in out) { out.lat = now.lat.trim() ? Number(now.lat) : null; out.lng = now.lng.trim() ? Number(now.lng) : null; }
  return out as VenueIn;
}

function VenueForm({ id, onDone }: { id: string | null; onDone: () => void }) {
  const t = useT();
  const x = useX();
  const a = x.venue.admin;
  const [before, setBefore] = useState<FormState | null>(id ? null : EMPTY);
  const [f, setF] = useState<FormState>(EMPTY);
  const [source, setSource] = useState<'admin' | 'venue'>('admin');
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!id) return;
    api.adminVenue(id).then(({ venue: v }) => {
      const s: FormState = {
        name: v.name, nameHe: v.nameHe ?? '', nameEn: v.nameEn ?? '', aliases: v.raw.aliases.join(', '), city: v.city ?? '', description: v.description ?? '', address: v.raw.address ?? '',
        lat: v.raw.lat === null ? '' : String(v.raw.lat), lng: v.raw.lng === null ? '' : String(v.raw.lng), phone: v.raw.phone ?? '', website: v.raw.website ?? '', bookingUrl: v.raw.bookingUrl ?? '', bookingAppUrl: v.raw.bookingAppUrl ?? '',
        courtsN: v.courtsN === null ? '' : String(v.courtsN),
      };
      setBefore(s); setF(s);
    }).catch((e) => setErr(errText(e, x.venue.errors, t.errors)));
  }, [id]);
  if (!before) return err ? <p className="notice error">{err}</p> : <p className="muted">{t.loading}</p>;
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setErr('');
    try {
      const d = { ...diff(before, f), source };
      if (id) await api.adminVenuePatch(id, d); else await api.adminVenueCreate({ ...d, name: f.name.trim() });
      onDone();
    } catch (e2) { setErr(errText(e2, x.venue.errors, t.errors)); }
  };
  return (
    <form className="card stack" onSubmit={save}>
      {FIELDS.map((k) => (
        <label key={k} className="field"><span>{a.fields[k]}</span>
          <input dir={['lat', 'lng', 'phone', 'website', 'bookingUrl', 'bookingAppUrl', 'courtsN', 'nameEn'].includes(k) ? 'ltr' : 'auto'} required={k === 'name'} inputMode={k === 'lat' || k === 'lng' ? 'decimal' : k === 'courtsN' ? 'numeric' : undefined} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
        </label>
      ))}
      <label className="field"><span>{a.fields.source}</span>
        <select value={source} onChange={(e) => setSource(e.target.value as 'admin' | 'venue')}><option value="admin">{a.sourceOpt.admin}</option><option value="venue">{a.sourceOpt.venue}</option></select>
      </label>
      {err && <p className="notice error" role="alert">{err}</p>}
      <div className="row"><button className="btn primary">{a.save}</button><button type="button" className="btn" onClick={onDone}>{t.cancel}</button></div>
    </form>
  );
}

function Candidate({ c, verified, run }: { c: VenueCandidate; verified: VenueListItem[]; run: (f: () => Promise<unknown>) => void }) {
  const x = useX();
  const a = x.venue.admin;
  const [into, setInto] = useState(c.evidence?.possibleDuplicateOf ?? '');
  const [editing, setEditing] = useState(false);
  const dup = c.evidence?.possibleDuplicateOf ? verified.find((v) => v.id === c.evidence!.possibleDuplicateOf) : null;
  return (
    <li className="card stack tight">
      <div className="row between"><b dir="auto">{c.name}{c.city ? `, ${c.city}` : ''}</b><span className="pill quiet">{a.source[c.source] ?? c.source}</span></div>
      {c.suggestedBy && <p className="muted small" dir="auto">{c.suggestedBy}{c.evidence?.note ? `: ${c.evidence.note}` : ''}</p>}
      {c.evidence?.possibleDuplicateOf && <p className="notice">{fill(a.maybeDup, { name: dup?.name ?? c.evidence.possibleDuplicateOf })}</p>}
      <p className="muted small" dir="auto">{[c.address, c.phone, c.website, c.lat !== null ? `${c.lat}, ${c.lng}` : null, c.evidence?.area].filter(Boolean).join(' · ')}</p>
      {c.external.map((e) => (
        <p key={e.id} className="muted small" dir="ltr">{e.provider}: {e.id}
          {e.provider === 'google' && <> <a href={`https://www.google.com/maps/search/?api=1&query=padel&query_place_id=${encodeURIComponent(e.id)}`} target="_blank" rel="noopener noreferrer">{x.venue.navWith.google}</a></>}
          {e.provider === 'osm' && <> <a href={`https://www.openstreetmap.org/${e.id}`} target="_blank" rel="noopener noreferrer">OpenStreetMap</a></>}
        </p>
      ))}
      <div className="row">
        <button className="btn small primary" onClick={() => run(() => api.adminVenueAct(c.id, 'verify'))}>{a.verify}</button>
        <button className="btn small" onClick={() => setEditing(!editing)}>{a.edit}</button>
        <button className="btn small danger" onClick={() => run(() => api.adminVenueAct(c.id, 'reject'))}>{a.reject}</button>
      </div>
      <div className="row">
        <select aria-label={a.mergePick} value={into} onChange={(e) => setInto(e.target.value)}><option value="">{a.mergePick}</option>{verified.map((v) => <option key={v.id} value={v.id}>{v.name}{v.city ? `, ${v.city}` : ''}</option>)}</select>
        <button className="btn small" disabled={!into} onClick={() => run(() => api.adminVenueAct(c.id, 'merge', { into }))}>{a.merge}</button>
      </div>
      {editing && <VenueForm id={c.id} onDone={() => { setEditing(false); run(async () => undefined); }} />}
    </li>
  );
}

/** #/chat/venues/admin */
export function VenueAdminPage() {
  const t = useT();
  const x = useX();
  const a = x.venue.admin;
  const { me } = useMe();
  const [d, setD] = useState<VenueAdmin | null>(null);
  const [verified, setVerified] = useState<VenueListItem[]>([]);
  const [editing, setEditing] = useState<string | 'new' | null>(null);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [member, setMember] = useState<Record<string, string>>({});
  const load = useCallback(async () => {
    try { const [q, v] = await Promise.all([api.adminVenues(), api.venues()]); setD(q); setVerified(v.venues); } catch (e) { setNote({ ok: false, text: errText(e, x.venue.errors, t.errors) }); }
  }, [x, t]);
  useEffect(() => { load(); }, []);
  const run = async (f: () => Promise<unknown>) => {
    setNote(null);
    try { await f(); } catch (e) { setNote({ ok: false, text: errText(e, x.venue.errors, t.errors) }); }
    await load();
  };
  if (!me?.isAdmin) return <p className="notice error">{x.venue.errors.not_found}</p>;
  if (!d) return note ? <p className="notice error">{note.text}</p> : <p className="muted">{t.loading}</p>;
  const s = d.sync;
  const sync = async (provider: 'osm' | 'google') => {
    setNote(null);
    try { const r = await api.adminSyncRun(provider); setNote({ ok: true, text: a.started[r.started[provider]] ?? r.started[provider] }); } catch (e) { setNote({ ok: false, text: errText(e, x.venue.errors, t.errors) }); }
    await load();
  };
  return (
    <>
      <h1>{a.title}</h1>
      <p className="muted">{fill(a.counts, { verified: d.counts.verified, communities: d.counts.communities, waiting: d.counts.waiting })}</p>
      {note && <p className={`notice ${note.ok ? '' : 'error'}`} role={note.ok ? 'status' : 'alert'}>{note.text}</p>}

      <section className="stack"><h2>{a.queue}</h2>
        {!d.queue.length && <p className="muted">{a.queueEmpty}</p>}
        <ul className="clist">{d.queue.map((c) => <Candidate key={c.id} c={c} verified={verified} run={run} />)}</ul>
      </section>

      {!!d.reports.length && (
        <section className="stack"><h2>{a.reports}</h2>
          <ul className="clist">{d.reports.map((r) => (
            <li key={r.id} className="card stack tight">
              <b dir="auto">{r.name}{r.city ? `, ${r.city}` : ''}: {x.venue.reportField[r.field]}</b>
              {r.note && <p dir="auto">{r.note}</p>}
              <div className="row"><button className="btn small" onClick={() => setEditing(r.court_id)}>{a.edit}</button><button className="btn small primary" onClick={() => run(() => api.adminVenueReport(r.id, 'resolve'))}>{a.resolve}</button><button className="btn small" onClick={() => run(() => api.adminVenueReport(r.id, 'dismiss'))}>{a.dismiss}</button></div>
            </li>
          ))}</ul>
        </section>
      )}

      <section className="stack"><h2>{x.venue.directory}</h2>
        <button className="btn start" onClick={() => setEditing(editing === 'new' ? null : 'new')}>{a.addVenue}</button>
        {editing === 'new' && <VenueForm id={null} onDone={() => { setEditing(null); load(); }} />}
        <ul className="clist">{verified.map((v) => (
          <li key={v.id} className="card stack tight">
            <div className="row between"><b dir="auto">{v.name}{v.city ? `, ${v.city}` : ''}</b>{v.closed && <span className="pill s-failed">{x.venue.closed}</span>}</div>
            <div className="row">
              <button className="btn small" onClick={() => setEditing(editing === v.id ? null : v.id)}>{a.edit}</button>
              <button className="btn small" onClick={() => run(() => api.adminVenueAct(v.id, v.closed ? 'reopen' : 'close'))}>{v.closed ? a.reopen : a.close}</button>
              <button className="btn small" onClick={() => run(() => api.adminVenueAct(v.id, 'verify'))}>{x.venue.openChat}</button>
            </div>
            {editing === v.id && (
              <>
                <VenueForm id={v.id} onDone={() => { setEditing(null); load(); }} />
                <form className="row" onSubmit={(e) => { e.preventDefault(); const u = (member[v.id] ?? '').replace(/^@/, '').trim(); if (u) run(() => api.adminVenueAct(v.id, 'remove-member', { username: u })).then(() => setMember({ ...member, [v.id]: '' })); }}>
                  <input dir="ltr" aria-label={a.removeMember} placeholder={a.removeMember} value={member[v.id] ?? ''} onChange={(e) => setMember({ ...member, [v.id]: e.target.value })} /><button className="btn small danger">{x.chat.remove}</button>
                </form>
              </>
            )}
          </li>
        ))}</ul>
      </section>

      <section className="card stack"><h2>{a.sync}</h2>
        <label className="field"><span>{a.interval}</span>
          <select value={s.intervalDays} onChange={(e) => run(() => api.adminSyncSet({ intervalDays: Number(e.target.value) as 7 | 14 | 30 }))}>{[7, 14, 30].map((n) => <option key={n} value={n}>{n}</option>)}</select>
        </label>
        <p className="muted small">{fill(a.cap, { n: s.requestCap })}</p>
        {(['osm', 'google'] as const).map((p) => {
          const usable = p === 'osm' || (s.googleKey && s.googleSwitch);
          return (
            <div key={p} className="row between">
              <span><b>{a.provider[p]}</b> <span className={`pill ${s[p] ? 'm-ok' : 'quiet'}`}>{p === 'google' && !s.googleKey ? a.noKey : s[p] ? a.on : a.off}</span></span>
              <span className="row">
                {usable && <button className="btn small" onClick={() => run(() => api.adminSyncSet({ [p]: !s[p] }))}>{s[p] ? a.off : a.on}</button>}
                <button className="btn small primary" disabled={!s[p]} onClick={() => sync(p)}>{a.runNow}</button>
              </span>
            </div>
          );
        })}
        <p className="muted small">{fill(a.gaps, { n: s.gaps.osm.length + s.gaps.google.length })}{s.gaps.capped.length ? ` · ${fill(a.capped, { list: s.gaps.capped.join(', ') })}` : ''}</p>
        {!!s.runs.length && <><b>{a.lastRuns}</b><ul className="plainlist small">{s.runs.map((r) => <li key={r.id}><span dir="ltr">{new Date(r.started_at).toLocaleString()}</span> {fill(a.runLine, { provider: r.provider, status: r.status, requests: r.requests, candidates: r.candidates, matched: r.matched })}{r.error ? ` (${r.error})` : ''}</li>)}</ul></>}
        <p className="muted small" dir="ltr">{x.venue.osm}</p>
      </section>
    </>
  );
}
