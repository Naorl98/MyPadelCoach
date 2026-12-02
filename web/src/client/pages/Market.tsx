// Second-hand rackets: browse, one listing, and the seller's own list. The editor is in MarketEdit.tsx.
import { FormEvent, useContext, useEffect, useRef, useState } from 'react';
import { ANGLES, SHAPES } from '../../shared/rackets';
import { api, ApiError, Listing, onListingChanged, ReportReason, Shape } from '../api';
import { Avatar, ConfirmBox } from '../components/Avatar';
import { Gallery } from '../components/Gallery';
import { fill, I18n, useT } from '../i18n';
import { errText } from '../me';
import { useX, XStrings } from '../strings';

const go = (hash: string) => { location.hash = hash; };

export const listingName = (x: XStrings, l: { brand: string; model: string }) => `${l.brand} ${l.model}`.trim() || x.market.untitled;

export function Price({ value }: { value: number | null }) {
  const x = useX();
  if (value === null) return <span className="muted small">{x.market.noPrice}</span>;
  return <span className="kar price" dir="ltr">{value.toLocaleString('he-IL')} ₪</span>;
}

export function matchesText(x: XStrings, l: Pick<Listing, 'matchesKind' | 'matchesN'>): string {
  const m = x.market;
  if (l.matchesKind === 'unknown') return m.matchesUnknown;
  if (!l.matchesKind || l.matchesN === null) return m.notStated;
  if (l.matchesKind === 'approx') return fill(m.matchesApprox, { n: l.matchesN });
  return l.matchesN === 1 ? m.matchesExact1 : fill(m.matchesExact, { n: l.matchesN });
}

export function StatusTag({ status }: { status: Listing['status'] }) {
  const x = useX();
  return <span className={`pill ${status === 'published' ? 'good' : status === 'sold' ? 'quiet' : 'warn'}`}>{status === 'published' ? x.market.available : status === 'sold' ? x.market.sold : x.market.draft}</span>;
}

function Card({ l }: { l: Listing }) {
  const x = useX();
  const name = listingName(x, l);
  return (
    <li>
      <a className={`mcard ${l.status === 'sold' ? 'sold' : ''}`} href={`#/market/${l.id}`}>
        <span className="mpic">
          {l.photos.front ? <img src={l.photos.front} alt="" loading="lazy" /> : <span className="muted small">{x.market.noPhoto}</span>}
          {l.status === 'sold' && <span className="soldtag">{x.market.sold}</span>}
        </span>
        <span className="mbody">
          <b dir="auto">{name}</b>
          <Price value={l.priceIls} />
          <span className="row mmeta">
            {l.condition && <span className="small muted">{x.market.conditions[l.condition]}</span>}
            <StatusTag status={l.status} />
          </span>
        </span>
      </a>
    </li>
  );
}

export function MarketHome() {
  const t = useT();
  const x = useX();
  const m = x.market;
  const [q, setQ] = useState('');
  const [term, setTerm] = useState('');
  const [shape, setShape] = useState<Shape | ''>('');
  const [list, setList] = useState<Listing[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const gen = useRef(0);
  useEffect(() => { const id = setTimeout(() => setTerm(q.trim()), 300); return () => clearTimeout(id); }, [q]);
  const load = async (cursor: string | null) => {
    const g = ++gen.current;
    setBusy(true);
    try {
      const r = await api.market(cursor, term, shape);
      if (g !== gen.current) return;
      setList((old) => (!cursor || !old ? r.listings : [...old, ...r.listings.filter((l) => !old.some((o) => o.id === l.id))]));
      setNext(r.next);
      setErr(null);
    } catch (e) { if (g === gen.current) setErr(errText(e, m.errors, t.errors)); } finally { if (g === gen.current) setBusy(false); }
  };
  useEffect(() => { setList(null); load(null); }, [term, shape]);
  useEffect(() => onListingChanged(() => { load(null); }), [term, shape]);
  return (
    <>
      <div className="stack tight">
        <h1>{m.title}</h1>
        <p className="muted small">{m.disclaimer}</p>
      </div>
      <div className="row">
        <a className="btn primary grow" href="#/market/new">{m.publishRacket}</a>
        <a className="btn" href="#/market/mine">{m.mine}</a>
      </div>
      <div className="stack tight" role="search">
        <input type="search" dir="auto" maxLength={60} enterKeyHint="search" placeholder={m.search} aria-label={m.search} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="chips" role="group" aria-label={m.shapeFilter}>
          {(['', ...SHAPES] as const).map((s) => (
            <button type="button" key={s || 'all'} className={`chip tap ${shape === s ? 'on' : ''}`} aria-pressed={shape === s} onClick={() => setShape(s)}>{s ? m.shapes[s] : m.allShapes}</button>
          ))}
        </div>
      </div>
      {err && <p className="notice error" role="alert">{err} <button type="button" className="btn small tap" onClick={() => load(null)}>{t.retry}</button></p>}
      {!list && !err && <p className="muted" role="status">{t.loading}</p>}
      {list && list.length === 0 && <p className="emptybox">{term || shape ? m.emptyFiltered : m.empty}</p>}
      {list && list.length > 0 && <ul className="mgrid">{list.map((l) => <Card key={l.id} l={l} />)}</ul>}
      {next && <button type="button" className="btn" disabled={busy} onClick={() => load(next)}>{m.more}</button>}
    </>
  );
}

export function MarketMine() {
  const t = useT();
  const x = useX();
  const m = x.market;
  const [list, setList] = useState<Listing[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api.marketMine().then((r) => { setList(r.listings); setErr(null); }).catch((e) => setErr(errText(e, m.errors, t.errors)));
  useEffect(() => { load(); return onListingChanged(() => { load(); }); }, []);
  const groups: [string, Listing[]][] = [
    [m.drafts, list?.filter((l) => l.status === 'draft') ?? []],
    [m.published, list?.filter((l) => l.status === 'published') ?? []],
    [m.soldGroup, list?.filter((l) => l.status === 'sold') ?? []],
  ];
  const draftNote = (l: Listing) => {
    const n = l.missingPhotos.length;
    if (n > 0) return n === 1 ? m.draftPhotosMissing1 : fill(m.draftPhotosMissingN, { n });
    return l.missingFields.length ? m.draftFieldsMissing : m.draftReady;
  };
  return (
    <>
      <div className="row">
        <h1 className="grow">{m.mineTitle}</h1>
        <a className="btn primary" href="#/market/new">{m.publishRacket}</a>
      </div>
      {err && <p className="notice error" role="alert">{err} <button type="button" className="btn small tap" onClick={load}>{t.retry}</button></p>}
      {!list && !err && <p className="muted" role="status">{t.loading}</p>}
      {list && list.length === 0 && <p className="emptybox">{m.mineEmpty}</p>}
      {groups.filter(([, ls]) => ls.length > 0).map(([title, ls]) => (
        <section key={title} className="stack tight">
          <h2>{title}</h2>
          <ul className="convlist">
            {ls.map((l) => (
              <li key={l.id}>
                <a className="convrow" href={`#/market/${l.id}`}>
                  <span className="mthumb">{l.photos.front && <img src={l.photos.front} alt="" loading="lazy" />}</span>
                  <span className="grow">
                    <b dir="auto">{listingName(x, l)}</b>
                    <span className="row"><Price value={l.priceIls} />{l.status === 'draft' && <span className="muted small">{draftNote(l)}</span>}</span>
                  </span>
                  <StatusTag status={l.status} />
                </a>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

const REASONS: ReportReason[] = ['abuse', 'privacy', 'spam', 'other'];

function ReportListing({ id, onDone }: { id: string; onDone: (sent: boolean) => void }) {
  const t = useT();
  const x = useX();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!reason) { setErr(x.social.reportPick); return; }
    setBusy(true);
    setErr(null);
    try { await api.flag('listing', id, reason, note.trim()); onDone(true); } catch (e2) { setErr(errText(e2, x.market.errors, t.errors)); setBusy(false); }
  };
  return (
    <form ref={ref} tabIndex={-1} className="card stack tight confirmbox" aria-label={x.market.reportTitle} onSubmit={send} onKeyDown={(e) => { if (e.key === 'Escape') onDone(false); }}>
      <b>{x.market.reportTitle}</b>
      <p className="muted small">{x.market.reportHint}</p>
      <div className="stack tight" role="group" aria-label={x.market.report}>
        {REASONS.map((r) => (
          <button type="button" key={r} className={`btn pickbtn ${reason === r ? 'sel' : ''}`} aria-pressed={reason === r} onClick={() => { setReason(r); setErr(null); }}>{x.social.reasons[r]}</button>
        ))}
      </div>
      <label className="field"><span>{x.social.reportNote}</span><textarea dir="auto" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {err && <p className="notice error" role="alert">{err}</p>}
      <div className="row">
        <button className="btn primary tap" disabled={busy}>{x.social.reportSend}</button>
        <button type="button" className="btn tap" disabled={busy} onClick={() => onDone(false)}>{t.cancel}</button>
      </div>
    </form>
  );
}

function ContactForm({ l, name, onCancel }: { l: Listing; name: string; onCancel: () => void }) {
  const t = useT();
  const x = useX();
  const m = x.market;
  const [body, setBody] = useState(fill(m.contactDefault, { name }));
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try { go(`/chat/${(await api.chatDirect(l.seller.username, body.trim() || undefined, undefined, l.id)).id}`); }
    catch (e2) {
      setErr(e2 instanceof ApiError && e2.status === 429 ? m.contactErrors.rate_limited : errText(e2, m.contactErrors, t.errors));
      setBusy(false);
    }
  };
  return (
    <form className="card stack tight" onSubmit={send} onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}>
      <label className="field"><span>{m.contactLabel}</span><textarea ref={ref} dir="auto" rows={3} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} /></label>
      <p className="muted small">{m.contactNote}</p>
      {err && <p className="notice error" role="alert">{err}</p>}
      <div className="row">
        <button className="btn primary tap" disabled={busy}>{m.contactSend}</button>
        <button type="button" className="btn tap" disabled={busy} onClick={onCancel}>{t.cancel}</button>
      </div>
    </form>
  );
}

export function ListingPage({ id }: { id: string }) {
  const t = useT();
  const x = useX();
  const m = x.market;
  const { locale } = useContext(I18n);
  const [l, setL] = useState<Listing | null>(null);
  const [gone, setGone] = useState<string | null>(null);
  const [panel, setPanel] = useState<'none' | 'contact' | 'report' | 'unpublish' | 'delete'>('none');
  const [reported, setReported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [missing, setMissing] = useState<{ fields: string[]; photos: string[] } | null>(null);
  // the newest request wins: an answer that was asked for before a later change never overwrites a fresher one
  const gen = useRef(0);
  const leaving = useRef(false);
  const load = () => {
    const g = ++gen.current;
    return api.listing(id).then((r) => { if (g === gen.current) { setL(r.listing); setGone(null); } })
      .catch((e) => { if (g === gen.current && !leaving.current) setGone(e instanceof ApiError && e.status === 404 ? m.notFound : errText(e, m.errors, t.errors)); });
  };
  useEffect(() => { load(); return onListingChanged(() => { load(); }, id); }, [id]);
  if (gone) return <><p className="notice error" role="alert">{gone}</p><a className="btn start" href="#/market">{m.backToMarket}</a></>;
  if (!l) return <p className="muted" role="status">{t.loading}</p>;
  const name = listingName(x, l);
  const shots = ANGLES.map((a) => ({ angle: a, label: m.angles[a], url: l.photos[a] }));
  const act = async (a: 'publish' | 'sold' | 'unpublish') => {
    setBusy(true); setErr(null); setMissing(null);
    try { await api.listingAct(id, a); setPanel('none'); await load(); }
    catch (e) {
      const d = e instanceof ApiError ? (e.data as { missingFields?: string[]; missingPhotos?: string[] } | undefined) : undefined;
      if (e instanceof ApiError && (e.code === 'photos_missing' || e.code === 'incomplete')) setMissing({ fields: d?.missingFields ?? [], photos: d?.missingPhotos ?? [] });
      else setErr(errText(e, m.errors, t.errors));
    }
    setBusy(false);
  };
  const remove = async () => {
    setBusy(true); setErr(null);
    leaving.current = true;
    try { await api.deleteListing(id); go('/market/mine'); } catch (e) { leaving.current = false; setErr(errText(e, m.errors, t.errors)); setBusy(false); }
  };
  const date = l.publishedAt ? new Date(l.publishedAt).toLocaleDateString(locale === 'en' ? 'en-GB' : 'he-IL', { day: 'numeric', month: 'long', year: 'numeric' }) : null;
  return (
    <>
      {l.mine && l.status === 'draft' && <p className="notice draft" role="status">{m.previewBanner}</p>}
      <Gallery shots={shots} name={name} shape={l.shape} />
      <div className="stack tight">
        <h1 dir="auto">{name}</h1>
        <div className="row"><span className="bigprice"><Price value={l.priceIls} /></span><StatusTag status={l.status} />{l.mine && <span className="pill">{m.yours}</span>}</div>
      </div>
      <section className="card" aria-label={m.facts}>
        <dl className="plist">
          <div className="prow"><dt>{m.shape}</dt><dd>{l.shape ? m.shapes[l.shape] : m.notStated}</dd></div>
          <div className="prow"><dt>{m.condition}</dt><dd>{l.condition ? m.conditions[l.condition] : m.notStated}</dd></div>
          <div className="prow"><dt>{m.damage}</dt><dd dir="auto">{l.damage === 'none_known' ? m.damageNone : l.damage === 'has' ? l.damageNote || m.damageHasOpt : m.notStated}</dd></div>
          <div className="prow"><dt>{m.matches}</dt><dd>{matchesText(x, l)}</dd></div>
        </dl>
      </section>
      {l.description && <section className="stack tight"><h2>{m.description}</h2><p className="caption" dir="auto">{l.description}</p></section>}
      {date && <p className="muted small">{fill(m.publishedOn, { date })}</p>}
      <section className="stack tight">
        <h2>{m.seller}</h2>
        <a className="card row who sellerrow" href={`#/u/${encodeURIComponent(l.seller.username)}`} aria-label={fill(m.sellerProfile, { name: l.seller.name })}>
          <Avatar sm name={l.seller.name} url={l.seller.avatarUrl} />
          <span className="grow"><b dir="auto">{l.seller.name}</b><small className="muted" dir="ltr">@{l.seller.username}</small></span>
        </a>
      </section>
      {err && <p className="notice error" role="alert">{err}</p>}
      {missing && (
        <div className="notice error" role="alert">
          <b>{m.missingTitle}</b>
          <ul className="plainlist">
            {missing.fields.map((f) => <li key={f}>{m.fieldNames[f] ?? f}</li>)}
            {missing.photos.length > 0 && <li>{fill(m.missingPhotosLine, { list: missing.photos.map((a) => m.angles[a] ?? a).join(', ') })}</li>}
          </ul>
          <a className="btn small tap" href={`#/market/${id}/edit`}>{m.edit}</a>
        </div>
      )}
      {l.mine ? (
        <section className="stack tight">
          <div className="row">
            {l.status === 'draft' && <button type="button" className="btn primary" disabled={busy} onClick={() => act('publish')}>{m.publish}</button>}
            <a className="btn" href={`#/market/${id}/edit`}>{m.edit}</a>
            {l.status === 'published' && <button type="button" className="btn" disabled={busy} onClick={() => act('sold')}>{m.markSold}</button>}
            {l.status === 'sold' && <button type="button" className="btn" disabled={busy} onClick={() => act('publish')}>{m.relist}</button>}
            {l.status !== 'draft' && <button type="button" className="btn" disabled={busy} aria-expanded={panel === 'unpublish'} onClick={() => setPanel('unpublish')}>{m.unpublish}</button>}
            <button type="button" className="btn danger" disabled={busy} aria-expanded={panel === 'delete'} onClick={() => setPanel('delete')}>{m.remove}</button>
          </div>
          {panel === 'unpublish' && <ConfirmBox title={m.unpublishTitle} action={m.unpublish} danger busy={busy} onCancel={() => setPanel('none')} onConfirm={() => act('unpublish')}><p className="small">{m.unpublishBody}</p></ConfirmBox>}
          {panel === 'delete' && <ConfirmBox title={m.removeTitle} action={m.remove} danger busy={busy} onCancel={() => setPanel('none')} onConfirm={remove}><p className="small">{m.removeBody}</p></ConfirmBox>}
        </section>
      ) : (
        <section className="stack tight">
          {l.status === 'sold'
            ? <p className="notice" role="status">{m.soldNote}</p>
            : panel === 'contact'
              ? <ContactForm l={l} name={name} onCancel={() => setPanel('none')} />
              : <><button type="button" className="btn primary big" onClick={() => setPanel('contact')}>{m.contact}</button><p className="muted small">{m.contactNote}</p></>}
          {reported
            ? <p className="notice" role="status">{m.reported}</p>
            : panel === 'report'
              ? <ReportListing id={id} onDone={(sent) => { setPanel('none'); if (sent) setReported(true); }} />
              : <button type="button" className="link start tapline" onClick={() => setPanel('report')}>{m.report}</button>}
        </section>
      )}
    </>
  );
}
