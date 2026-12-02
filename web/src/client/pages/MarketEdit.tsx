// The listing editor: one component for a new racket and for an existing listing.
import { useEffect, useRef, useState } from 'react';
import { ANGLES, CATALOG, CONDITIONS, SHAPES } from '../../shared/rackets';
import { Angle, api, ApiError, Condition, Listing, ListingIn, Shape } from '../api';
import { replaceRoute } from '../App';
import { fill, useT } from '../i18n';
import { errText } from '../me';
import { downscalePhoto } from '../photo';
import { useX } from '../strings';

const OTHER = '__other';
const FIELD_ORDER = ['brand', 'model', 'shape', 'priceIls', 'description', 'condition', 'damage', 'damageNote', 'matchesKind', 'matchesN'];
const wholeIn = (s: string, lo: number, hi: number): number | null => {
  const v = s.trim();
  if (!/^\d+$/.test(v)) return null;
  const n = Number(v);
  return n >= lo && n <= hi ? n : null;
};

interface Form {
  brandSel: string; brandText: string; modelSel: string; modelText: string; shape: Shape | ''; price: string; description: string;
  condition: Condition | ''; damage: 'none_known' | 'has' | ''; damageNote: string; matchesKind: 'exact' | 'approx' | 'unknown' | ''; matchesN: string;
}
const BLANK: Form = { brandSel: '', brandText: '', modelSel: '', modelText: '', shape: '', price: '', description: '', condition: '', damage: '', damageNote: '', matchesKind: '', matchesN: '' };
const NO_PHOTOS: Record<Angle, string | null> = { front: null, back: null, right: null, left: null, top: null };

function toForm(l: Listing): Form {
  const known = l.brand in CATALOG;
  const listed = known && CATALOG[l.brand].includes(l.model);
  return {
    brandSel: known ? l.brand : l.brand ? OTHER : '', brandText: known ? '' : l.brand,
    modelSel: listed ? l.model : known && l.model ? OTHER : '', modelText: listed ? '' : l.model,
    shape: l.shape ?? '', price: l.priceIls === null ? '' : String(l.priceIls), description: l.description, condition: l.condition ?? '',
    damage: l.damage ?? '', damageNote: l.damageNote, matchesKind: l.matchesKind ?? '', matchesN: l.matchesN === null ? '' : String(l.matchesN),
  };
}

/** What is sent: a value the server would refuse (a price out of range) is sent as "not filled in". */
function toPayload(f: Form): ListingIn {
  const freeModel = f.brandSel === OTHER || f.modelSel === OTHER;
  const counted = f.matchesKind === 'exact' || f.matchesKind === 'approx';
  return {
    brand: (f.brandSel === OTHER ? f.brandText : f.brandSel).trim(), model: (freeModel ? f.modelText : f.modelSel).trim(),
    shape: f.shape || null, priceIls: wholeIn(f.price, 1, 100_000), description: f.description.trim(), condition: f.condition || null,
    damage: f.damage || null, damageNote: f.damage === 'has' ? f.damageNote.trim() : '',
    matchesKind: f.matchesKind || null, matchesN: counted ? wholeIn(f.matchesN, 0, 5000) : null,
  };
}

/** Numbers that were typed but cannot be sent as they are. */
function badNumbers(f: Form): string[] {
  const bad: string[] = [];
  if (f.price.trim() && wholeIn(f.price, 1, 100_000) === null) bad.push('priceIls');
  if ((f.matchesKind === 'exact' || f.matchesKind === 'approx') && f.matchesN.trim() && wholeIn(f.matchesN, 0, 5000) === null) bad.push('matchesN');
  return bad;
}

function Slot({ angle, url, busy, err, bad, canRemove, onFile, onRemove }: {
  angle: Angle; url: string | null; busy: boolean; err: string | null; bad: boolean; canRemove: boolean; onFile: (f: File) => void; onRemove: () => void;
}) {
  const x = useX();
  const m = x.market;
  const label = m.angles[angle];
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onFile(f); };
  return (
    <li className={`slot ${url ? '' : 'missing'} ${bad ? 'bad' : ''}`}>
      <div className="slotpic">{url ? <img src={url} alt={fill(m.photoOf, { angle: label })} /> : <span aria-hidden>{m.photoMissing}</span>}</div>
      <div className="grow stack tight">
        <div>
          <b>{label}</b> {!url && <span className="pill warn">{m.photoMissing}</span>}
          <p className="muted small">{m.angleHints[angle]}</p>
        </div>
        <div className="row">
          <label className={`btn small tap filebtn ${busy ? 'off' : ''}`}>
            <input id={`mp-${angle}`} className="vh" type="file" accept="image/*" capture="environment" disabled={busy} onChange={pick} aria-label={`${label}: ${url ? m.reshoot : m.shoot}`} />
            {url ? m.reshoot : m.shoot}
          </label>
          <label className={`btn small tap filebtn ${busy ? 'off' : ''}`}>
            <input className="vh" type="file" accept="image/*" disabled={busy} onChange={pick} aria-label={`${label}: ${url ? m.replace : m.pick}`} />
            {url ? m.replace : m.pick}
          </label>
          {url && canRemove && <button type="button" className="btn small tap danger" disabled={busy} aria-label={`${label}: ${m.removePhoto}`} onClick={onRemove}>{m.removePhoto}</button>}
        </div>
        {busy && <div role="status" className="stack tight"><span className="small">{m.uploading}</span><div className="bar indeterminate"><div /></div></div>}
        {err && <p className="notice error" role="alert">{err}</p>}
      </div>
    </li>
  );
}

export function ListingEditor({ id }: { id?: string }) {
  const t = useT();
  const x = useX();
  const m = x.market;
  const [lid, setLid] = useState<string | null>(null);
  const [status, setStatus] = useState<Listing['status']>('draft');
  const [f, setF] = useState<Form>(BLANK);
  const [photos, setPhotos] = useState(NO_PHOTOS);
  const [loading, setLoading] = useState(!!id);
  const [gone, setGone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [slotBusy, setSlotBusy] = useState<Partial<Record<Angle, boolean>>>({});
  const [slotErr, setSlotErr] = useState<Partial<Record<Angle, string>>>({});
  const [bad, setBad] = useState<{ fields: string[]; photos: string[] }>({ fields: [], photos: [] });
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const known = useRef<string | null>(null); // the listing this form already holds
  const creating = useRef<Promise<string> | null>(null);
  const form = useRef(f);
  form.current = f;

  useEffect(() => {
    if (id && id === known.current) return; // the draft this form just created: nothing to load
    known.current = id ?? null;
    setLid(id ?? null); setF(BLANK); setPhotos(NO_PHOTOS); setStatus('draft'); setBad({ fields: [], photos: [] }); setErr(null); setNote(null); setGone(null); setSlotErr({}); setSlotBusy({});
    creating.current = null;
    if (!id) { setLoading(false); return; }
    setLoading(true);
    let alive = true;
    api.listing(id).then((r) => {
      if (!alive) return;
      if (!r.listing.mine) { setGone(m.notFound); return; }
      setF(toForm(r.listing)); setPhotos(r.listing.photos); setStatus(r.listing.status);
    }).catch((e) => { if (alive) setGone(e instanceof ApiError && e.status === 404 ? m.notFound : errText(e, m.errors, t.errors)); }).finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [id]);

  const set = <K extends keyof Form>(k: K, v: Form[K], ...clear: string[]) => {
    setF((o) => ({ ...o, [k]: v }));
    setNote(null);
    if (clear.length) setBad((b) => ({ ...b, fields: b.fields.filter((n) => !clear.includes(n)) }));
  };

  /** The id of this listing; the draft is created from the fields as they are now when it does not exist yet. */
  const ensureId = (): Promise<string> => {
    if (lid) return Promise.resolve(lid);
    creating.current ??= api.createListing(toPayload(form.current)).then((r) => {
      known.current = r.listing.id;
      setLid(r.listing.id);
      replaceRoute(`/market/${r.listing.id}/edit`);
      return r.listing.id;
    }).catch((e) => { creating.current = null; throw e; });
    return creating.current;
  };
  /** Create or update the listing with the fields as they are now. */
  const save = async (): Promise<string> => {
    if (!lid && !creating.current) return ensureId();
    const theId = await ensureId();
    const r = await api.patchListing(theId, toPayload(form.current));
    setStatus(r.listing.status);
    return theId;
  };

  const focusFirst = (fields: string[], angles: string[]) => {
    const first = FIELD_ORDER.find((k) => fields.includes(k));
    const target = first ? `mf-${first}` : angles.length ? `mp-${ANGLES.find((a) => angles.includes(a)) ?? angles[0]}` : null;
    if (target) requestAnimationFrame(() => { const el = document.getElementById(target); el?.focus(); el?.scrollIntoView({ block: 'center' }); });
  };
  const showMissing = (fields: string[], angles: string[]) => { setBad({ fields, photos: angles }); focusFirst(fields, angles); };
  /** Shows why a call failed: what is missing, as the server lists it, or a plain error. */
  const fail = (e: unknown) => {
    const d = e instanceof ApiError ? (e.data as { missingFields?: string[]; missingPhotos?: string[] } | undefined) : undefined;
    if (e instanceof ApiError && (e.code === 'incomplete' || e.code === 'photos_missing')) showMissing(d?.missingFields ?? [], d?.missingPhotos ?? []);
    else setErr(errText(e, m.errors, t.errors));
  };
  const begin = (): boolean => {
    setErr(null); setNote(null);
    const nums = badNumbers(f);
    if (nums.length) { showMissing(nums, []); return false; }
    setBad({ fields: [], photos: [] });
    setBusy(true);
    return true;
  };
  const saveDraft = async () => {
    if (!begin()) return;
    try { await save(); setNote(status === 'draft' ? m.draftSaved : m.changesSaved); } catch (e) { fail(e); }
    setBusy(false);
  };
  const preview = async () => {
    if (!begin()) return;
    try { location.hash = `/market/${await save()}`; } catch (e) { fail(e); setBusy(false); }
  };
  const publish = async () => {
    if (!begin()) return;
    try { const theId = await save(); await api.listingAct(theId, 'publish'); location.hash = `/market/${theId}`; } catch (e) { fail(e); setBusy(false); }
  };

  const upload = async (angle: Angle, file: File) => {
    setSlotErr((o) => ({ ...o, [angle]: undefined }));
    setSlotBusy((o) => ({ ...o, [angle]: true }));
    try {
      const blob = await downscalePhoto(file);
      const theId = await ensureId();
      const r = await api.putListingPhoto(theId, angle, blob);
      setPhotos((o) => ({ ...o, [angle]: r.url }));
      setBad((b) => ({ ...b, photos: b.photos.filter((a) => a !== angle) }));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : e instanceof Error ? e.message : '';
      setSlotErr((o) => ({ ...o, [angle]: e instanceof ApiError && e.status === 0 ? t.errors.network : m.photoErrors[code] ?? t.errors.generic }));
    }
    setSlotBusy((o) => ({ ...o, [angle]: false }));
  };
  const removePhoto = async (angle: Angle) => {
    if (!lid) return;
    setSlotErr((o) => ({ ...o, [angle]: undefined }));
    setSlotBusy((o) => ({ ...o, [angle]: true }));
    try { await api.deleteListingPhoto(lid, angle); setPhotos((o) => ({ ...o, [angle]: null })); }
    catch (e) { setSlotErr((o) => ({ ...o, [angle]: e instanceof ApiError && e.status === 0 ? t.errors.network : m.photoErrors[e instanceof ApiError ? e.code : ''] ?? t.errors.generic })); }
    setSlotBusy((o) => ({ ...o, [angle]: false }));
  };

  if (gone) return <><p className="notice error" role="alert">{gone}</p><a className="btn start" href="#/market/mine">{m.mine}</a></>;
  if (loading) return <p className="muted" role="status">{t.loading}</p>;

  const isBad = (k: string) => bad.fields.includes(k);
  const fieldErr = (k: string) => (isBad(k) ? <small className="fielderr" id={`me-${k}`}>{m.fieldErrors[k]}</small> : null);
  const aria = (k: string) => ({ 'aria-invalid': isBad(k) || undefined, 'aria-describedby': isBad(k) ? `me-${k}` : undefined });
  const missingAngles = ANGLES.filter((a) => !photos[a]);
  const missingList = missingAngles.map((a) => m.angles[a]).join(', ');
  const photoLine = missingAngles.length === 0 ? m.photosAll : missingAngles.length === 1 ? fill(m.photosMissing1, { list: missingList }) : fill(m.photosMissingN, { n: missingAngles.length, list: missingList });
  const models = f.brandSel && f.brandSel !== OTHER ? CATALOG[f.brandSel] ?? [] : [];
  const freeModel = f.brandSel === OTHER || f.modelSel === OTHER;
  const counted = f.matchesKind === 'exact' || f.matchesKind === 'approx';
  const draft = status === 'draft';
  const anySlotBusy = ANGLES.some((a) => slotBusy[a]);
  return (
    <form className="stack medit" noValidate onSubmit={(e) => { e.preventDefault(); if (draft) publish(); else saveDraft(); }}>
      <h1>{id || lid ? m.editTitle : m.newTitle}</h1>
      <section className="card stack">
        <label className="field"><span>{m.brand}</span>
          <select id="mf-brand" value={f.brandSel} {...aria('brand')} onChange={(e) => { setF((o) => ({ ...o, brandSel: e.target.value, modelSel: '', modelText: e.target.value === OTHER ? o.modelText : '' })); setNote(null); setBad((b) => ({ ...b, fields: b.fields.filter((n) => n !== 'brand') })); }}>
            <option value="">{m.choose}</option>
            {Object.keys(CATALOG).map((b) => <option key={b} value={b}>{b}</option>)}
            <option value={OTHER}>{m.other}</option>
          </select>
          {f.brandSel !== OTHER && fieldErr('brand')}
        </label>
        {f.brandSel === OTHER && (
          <label className="field"><span>{m.brandOther}</span>
            <input dir="auto" maxLength={40} value={f.brandText} {...aria('brand')} onChange={(e) => set('brandText', e.target.value, 'brand')} />
            {fieldErr('brand')}
          </label>
        )}
        {f.brandSel !== OTHER && (
          <label className="field"><span>{m.model}</span>
            <select id="mf-model" value={f.modelSel} disabled={!f.brandSel} {...aria('model')} onChange={(e) => set('modelSel', e.target.value, 'model')}>
              <option value="">{m.choose}</option>
              {models.map((v) => <option key={v} value={v}>{v}</option>)}
              <option value={OTHER}>{m.modelOther}</option>
            </select>
            {f.modelSel !== OTHER && fieldErr('model')}
          </label>
        )}
        {freeModel && (
          <label className="field"><span>{f.brandSel === OTHER ? m.model : m.modelText}</span>
            <input id={f.brandSel === OTHER ? 'mf-model' : undefined} dir="auto" maxLength={60} value={f.modelText} {...aria('model')} onChange={(e) => set('modelText', e.target.value, 'model')} />
            <small className="muted">{m.modelHint}</small>
            {fieldErr('model')}
          </label>
        )}
        <label className="field"><span>{m.shape}</span>
          <select id="mf-shape" value={f.shape} {...aria('shape')} onChange={(e) => set('shape', e.target.value as Shape | '', 'shape')}>
            <option value="">{m.choose}</option>
            {SHAPES.map((s) => <option key={s} value={s}>{m.shapes[s]}</option>)}
          </select>
          {fieldErr('shape')}
        </label>
        <label className="field"><span>{m.price}</span>
          <span className="pricein"><input id="mf-priceIls" type="text" inputMode="numeric" pattern="[0-9]*" dir="ltr" maxLength={6} autoComplete="off" value={f.price} {...aria('priceIls')} onChange={(e) => set('price', e.target.value.replace(/[^\d]/g, ''), 'priceIls')} /><b aria-hidden>{m.priceUnit}</b></span>
          <small className="muted">{m.priceHint}</small>
          {fieldErr('priceIls')}
        </label>
        <label className="field"><span>{m.condition}</span>
          <select id="mf-condition" value={f.condition} {...aria('condition')} onChange={(e) => set('condition', e.target.value as Condition | '', 'condition')}>
            <option value="">{m.choose}</option>
            {CONDITIONS.map((c) => <option key={c} value={c}>{m.conditions[c]}</option>)}
          </select>
          {fieldErr('condition')}
        </label>
        <label className="field"><span>{m.descLabel}</span>
          <textarea id="mf-description" dir="auto" rows={4} maxLength={2000} value={f.description} {...aria('description')} onChange={(e) => set('description', e.target.value, 'description')} />
          <small className="muted">{m.descHint}</small>
          {fieldErr('description')}
        </label>
      </section>

      <section className="card stack">
        <fieldset className={isBad('damage') ? 'badset' : ''} aria-describedby={isBad('damage') ? 'me-damage' : undefined}>
          <legend>{m.damageQ}</legend>
          <label className="check tap"><input id="mf-damage" type="radio" name="damage" checked={f.damage === 'none_known'} onChange={() => set('damage', 'none_known', 'damage', 'damageNote')} /><span>{m.damageNoneOpt}</span></label>
          <label className="check tap"><input type="radio" name="damage" checked={f.damage === 'has'} onChange={() => set('damage', 'has', 'damage')} /><span>{m.damageHasOpt}</span></label>
          {fieldErr('damage')}
        </fieldset>
        {f.damage === 'has' && (
          <label className="field"><span>{m.damageNote}</span>
            <textarea id="mf-damageNote" dir="auto" rows={2} maxLength={600} required value={f.damageNote} {...aria('damageNote')} onChange={(e) => set('damageNote', e.target.value, 'damageNote')} />
            {fieldErr('damageNote')}
          </label>
        )}
        <fieldset className={isBad('matchesKind') ? 'badset' : ''} aria-describedby={isBad('matchesKind') ? 'me-matchesKind' : undefined}>
          <legend>{m.matchesQ}</legend>
          {(['exact', 'approx', 'unknown'] as const).map((k, i) => (
            <label key={k} className="check tap"><input id={i === 0 ? 'mf-matchesKind' : undefined} type="radio" name="matches" checked={f.matchesKind === k} onChange={() => set('matchesKind', k, 'matchesKind', ...(k === 'unknown' ? ['matchesN'] : []))} /><span>{k === 'exact' ? m.mkExact : k === 'approx' ? m.mkApprox : m.mkUnknown}</span></label>
          ))}
          {fieldErr('matchesKind')}
        </fieldset>
        {counted && (
          <label className="field"><span>{m.matchesN}</span>
            <input id="mf-matchesN" type="text" inputMode="numeric" pattern="[0-9]*" dir="ltr" maxLength={4} autoComplete="off" className="numin" value={f.matchesN} {...aria('matchesN')} onChange={(e) => set('matchesN', e.target.value.replace(/[^\d]/g, ''), 'matchesN')} />
            {fieldErr('matchesN')}
          </label>
        )}
      </section>

      <section className="card stack" aria-labelledby="mph">
        <div>
          <h2 id="mph">{m.photosTitle}</h2>
          <p className="muted small">{m.photosLede}</p>
        </div>
        <p className={`notice ${missingAngles.length ? 'draft' : 'ok'}`} aria-live="polite">{photoLine}</p>
        <ul className="slots">
          {ANGLES.map((a) => (
            <Slot key={a} angle={a} url={photos[a]} busy={!!slotBusy[a]} err={slotErr[a] ?? null} bad={bad.photos.includes(a)} canRemove={draft}
              onFile={(file) => upload(a, file)} onRemove={() => removePhoto(a)} />
          ))}
        </ul>
      </section>

      {(bad.fields.length > 0 || bad.photos.length > 0) && (
        <div className="notice error" role="alert">
          <b>{m.missingTitle}</b>
          <ul className="plainlist">
            {FIELD_ORDER.filter((k) => bad.fields.includes(k)).map((k) => <li key={k}>{m.fieldErrors[k] ?? k}</li>)}
            {bad.photos.length > 0 && <li>{fill(m.missingPhotosLine, { list: bad.photos.map((a) => m.angles[a] ?? a).join(', ') })}</li>}
          </ul>
        </div>
      )}
      {err && <p className="notice error" role="alert">{err}</p>}
      {note && <p className="notice ok" role="status">{note} {!draft && lid && <a className="link tapline" href={`#/market/${lid}`}>{m.viewListing}</a>}</p>}
      <div className="row">
        {draft
          ? <>
              <button type="submit" className="btn primary big grow" disabled={busy || anySlotBusy}>{m.publish}</button>
              <button type="button" className="btn" disabled={busy || anySlotBusy} onClick={saveDraft}>{m.saveDraft}</button>
              <button type="button" className="btn" disabled={busy || anySlotBusy} onClick={preview}>{m.preview}</button>
            </>
          : <>
              <button type="button" className="btn primary big grow" disabled={busy || anySlotBusy} onClick={saveDraft}>{m.saveChanges}</button>
              {lid && <a className="btn" href={`#/market/${lid}`}>{m.viewListing}</a>}
            </>}
      </div>
    </form>
  );
}
