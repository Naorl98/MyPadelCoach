// Create or edit a listing. A new listing becomes a private draft on the server the first time something is
// saved or a photo is added; from then on every photo is uploaded on its own and can be replaced on its own.
// Whether a listing may be published is decided by the server: this screen only shows what it says is missing.
import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { ANGLES, CATALOG, CONDITIONS, SHAPES, type Angle } from '@/legacy/shared/rackets';
import { ApiError, errorText, fill, media, useApp } from '../../../../lib/app';
import { pickPhoto, toJpeg } from '../../../../lib/photo';
import { Btn, C, Section, Chip, Col, Field, H2, Loading, Notice, R, Row, Screen, Small, Txt, useDir } from '../../../../ui/kit';
import { confirm } from '../../../../ui/market';
import { marketApi, type Condition, type Listing, type ListingIn, type Shape } from '@/features/market';

interface Form { brand: string; model: string; shape: Shape | null; price: string; description: string; condition: Condition | null; damage: 'none_known' | 'has' | null; damageNote: string; matchesKind: 'exact' | 'approx' | 'unknown' | null; matchesN: string }
const EMPTY: Form = { brand: '', model: '', shape: null, price: '', description: '', condition: null, damage: null, damageNote: '', matchesKind: null, matchesN: '' };
const fromListing = (l: Listing): Form => ({ brand: l.brand, model: l.model, shape: l.shape, price: l.priceIls === null ? '' : String(l.priceIls), description: l.description, condition: l.condition, damage: l.damage, damageNote: l.damageNote, matchesKind: l.matchesKind, matchesN: l.matchesN === null ? '' : String(l.matchesN) });
const int = (s: string) => (s.trim() === '' || !/^\d+$/.test(s.trim()) ? null : Number(s.trim()));
const toBody = (f: Form): ListingIn => ({ brand: f.brand.trim(), model: f.model.trim(), shape: f.shape, priceIls: int(f.price), description: f.description.trim(), condition: f.condition, damage: f.damage, damageNote: f.damage === 'has' ? f.damageNote.trim() : '', matchesKind: f.matchesKind, matchesN: f.matchesKind && f.matchesKind !== 'unknown' ? int(f.matchesN) : null });

interface Slot { local?: string; progress?: number; error?: string }

export default function Edit() {
  const params = useLocalSearchParams<{ id: string }>();
  const { t, x, locale } = useApp();
  const m = x.market;
  const { row } = useDir();
  const [id, setId] = useState<string | null>(params.id === 'new' ? null : params.id);
  const idRef = useRef(id);
  const [l, setL] = useState<Listing | null>(null);
  const [f, setF] = useState<Form>(EMPTY);
  const [loading, setLoading] = useState(params.id !== 'new');
  const [slots, setSlots] = useState<Partial<Record<Angle, Slot>>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [missing, setMissing] = useState<{ fields: string[]; photos: Angle[] } | null>(null);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => { setF((p) => ({ ...p, [k]: v })); setOk(null); };
  const slot = (a: Angle, s: Slot | undefined) => setSlots((p) => ({ ...p, [a]: s }));

  useEffect(() => {
    if (params.id === 'new') return;
    marketApi.listing(params.id).then((r) => {
      if (!r.listing.mine) { router.replace(`/market/${params.id}`); return; }
      setL(r.listing); setF(fromListing(r.listing));
    }, (e) => setErr(errorText(e, t, m.errors))).finally(() => setLoading(false));
  }, [params.id]);

  /** The id of the draft, creating it on the server when this is a new listing. */
  const ensure = useCallback(async (): Promise<string> => {
    if (idRef.current) return idRef.current;
    const r = await marketApi.createListing(toBody(f));
    idRef.current = r.listing.id; setId(r.listing.id); setL(r.listing);
    return r.listing.id;
  }, [f]);

  const fail = (e: unknown) => {
    const d = e instanceof ApiError ? (e.data as { missingFields?: string[]; missingPhotos?: Angle[] } | undefined) : undefined;
    if (e instanceof ApiError && (e.code === 'incomplete' || e.code === 'photos_missing')) setMissing({ fields: d?.missingFields ?? [], photos: d?.missingPhotos ?? [] });
    else setErr(errorText(e, t, m.errors));
  };
  const save = async (): Promise<string | null> => {
    setErr(null); setOk(null); setMissing(null);
    try {
      const lid = await ensure();
      const r = await marketApi.patchListing(lid, toBody(f));
      setL(r.listing);
      return lid;
    } catch (e) { fail(e); return null; }
  };
  const onSave = async () => { setBusy('save'); const lid = await save(); if (lid) setOk(l && l.status !== 'draft' ? m.changesSaved : m.draftSaved); setBusy(null); };
  const onPreview = async () => { setBusy('preview'); const lid = await save(); setBusy(null); if (lid) router.push(`/market/${lid}`); };
  const onPublish = async () => {
    setBusy('publish');
    const lid = await save();
    if (lid) { try { await marketApi.listingAct(lid, 'publish'); router.replace(`/market/${lid}`); } catch (e) { fail(e); } }
    setBusy(null);
  };

  const addPhoto = async (a: Angle, from: 'camera' | 'library') => {
    setErr(null);
    let picked;
    try { picked = await pickPhoto(from); } catch { slot(a, { error: locale === 'en' ? 'Camera access was refused. Allow it in Settings, or choose a photo from the library.' : 'אין גישה למצלמה. אפשרו אותה בהגדרות, או בחרו תמונה מהגלריה.' }); return; }
    if (!picked) return;
    slot(a, { local: picked.uri, progress: 0 });
    try {
      const jpg = await toJpeg(picked);
      slot(a, { local: jpg.uri, progress: 0.02 });
      const lid = await ensure();
      await marketApi.putListingPhoto(lid, a, jpg.uri, (p) => slot(a, { local: jpg.uri, progress: Math.max(0.02, p) }));
      setL((await marketApi.listing(lid)).listing);
      slot(a, undefined);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : e instanceof Error ? e.message : '';
      slot(a, { error: m.photoErrors[code] ?? errorText(e, t) });
    }
  };
  const removePhoto = async (a: Angle) => {
    if (!id) return;
    try { await marketApi.deleteListingPhoto(id, a); setL((await marketApi.listing(id)).listing); } catch (e) { slot(a, { error: m.photoErrors[e instanceof ApiError ? e.code : ''] ?? errorText(e, t) }); }
  };
  const remove = async () => {
    if (!id || !(await confirm(m.removeTitle, m.removeBody, m.remove, t.cancel, true))) return;
    try { await marketApi.deleteListing(id); router.replace('/market/mine'); } catch (e) { setErr(errorText(e, t, m.errors)); }
  };

  if (loading) return <Screen tabs title={m.editTitle}><Loading label={t.loading} /></Screen>;
  const draft = !l || l.status === 'draft';
  const models = CATALOG[f.brand] ?? [];
  const missingPhotos = ANGLES.filter((a) => !l?.photos[a]);
  const fe = (k: string) => (missing?.fields.includes(k) ? m.fieldErrors[k] : null);

  return (
    <Screen tabs title={id ? m.editTitle : m.newTitle}
      footer={draft ? (
        <Row>
          <Btn label={m.saveDraft} busy={busy === 'save'} disabled={!!busy} style={{ flex: 1 }} onPress={() => void onSave()} />
          <Btn label={m.preview} busy={busy === 'preview'} disabled={!!busy} onPress={() => void onPreview()} />
          <Btn kind="primary" label={m.publish} busy={busy === 'publish'} disabled={!!busy} onPress={() => void onPublish()} />
        </Row>
      ) : (
        <Row>
          <Btn kind="primary" label={m.saveChanges} busy={busy === 'save'} disabled={!!busy} style={{ flex: 1 }} onPress={() => void onSave()} />
          <Btn label={m.viewListing} disabled={!!busy} onPress={() => router.push(`/market/${id}`)} />
        </Row>
      )}>
      <Section>
        <H2>{m.photosTitle}</H2>
        <Small>{m.photosLede}</Small>
        {ANGLES.map((a) => {
          const s = slots[a];
          const src = s?.local ? { uri: s.local } : media(l?.photos[a]);
          const uploading = s?.progress !== undefined;
          return (
            <View key={a} testID={`slot-${a}`} style={{ flexDirection: row, gap: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}>
              <View style={{ width: 92, height: 92, borderRadius: R, backgroundColor: C.sunken, overflow: 'hidden', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: src ? C.line : C.warnSoft }}>
                {src ? <Image source={src} style={{ width: 92, height: 92, opacity: uploading ? 0.5 : 1 }} contentFit="cover" accessibilityLabel={fill(m.photoOf, { angle: m.angles[a] })} /> : <Small center>{m.photoMissing}</Small>}
              </View>
              <View style={{ flex: 1, gap: 6 }}>
                <Txt weight="700">{m.angles[a]}</Txt>
                <Small>{m.angleHints[a]}</Small>
                {uploading ? (
                  <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round((s!.progress ?? 0) * 100) }} style={{ gap: 4 }}>
                    <View style={{ height: 6, borderRadius: 3, backgroundColor: C.line, overflow: 'hidden' }}><View style={{ height: 6, width: `${Math.round((s!.progress ?? 0) * 100)}%`, backgroundColor: C.accent }} /></View>
                    <Small>{`${m.uploading} ${Math.round((s!.progress ?? 0) * 100)}%`}</Small>
                  </View>
                ) : (
                  <Row wrap>
                    <Btn small icon="camera-outline" label={src ? m.reshoot : m.shoot} onPress={() => void addPhoto(a, 'camera')} />
                    <Btn small icon="images-outline" label={src ? m.replace : m.pick} onPress={() => void addPhoto(a, 'library')} />
                    {!!l?.photos[a] && draft && <Btn small kind="ghost" label={m.removePhoto} onPress={() => void removePhoto(a)} />}
                  </Row>
                )}
                {!!s?.error && <Txt size={13.5} tone="danger">{s.error}</Txt>}
              </View>
            </View>
          );
        })}
        <Small tone={missingPhotos.length ? 'warn' : 'accent'}>{missingPhotos.length === 0 ? m.photosAll : missingPhotos.length === 1 ? fill(m.photosMissing1, { list: m.angles[missingPhotos[0]] }) : fill(m.photosMissingN, { n: missingPhotos.length, list: missingPhotos.map((a) => m.angles[a]).join(', ') })}</Small>
      </Section>

      <Section>
        <Field label={m.brand} value={f.brand} onChangeText={(v) => set('brand', v)} maxLength={40} error={fe('brand')} autoCorrect={false} />
        <Row wrap>
          {Object.keys(CATALOG).map((b) => <Chip key={b} label={b} on={f.brand === b} onPress={() => set('brand', b)} />)}
        </Row>
        <Field label={m.model} hint={m.modelHint} value={f.model} onChangeText={(v) => set('model', v)} maxLength={60} error={fe('model')} autoCorrect={false} />
        {models.length > 0 && (
          <Row wrap>
            {models.map((b) => <Chip key={b} label={b} on={f.model === b} onPress={() => set('model', b)} />)}
          </Row>
        )}
      </Section>

      <Section>
        <Col gap={6}><Txt weight="600" size={15}>{m.shape}</Txt><Row wrap>{SHAPES.map((s) => <Chip key={s} label={m.shapes[s]} on={f.shape === s} onPress={() => set('shape', s)} />)}</Row>{!!fe('shape') && <Txt size={13.5} tone="danger">{fe('shape')}</Txt>}</Col>
        <Field label={`${m.price} (${m.priceUnit})`} hint={m.priceHint} value={f.price} onChangeText={(v) => set('price', v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" ltr error={fe('priceIls')} />
        <Col gap={6}><Txt weight="600" size={15}>{m.condition}</Txt><Row wrap>{CONDITIONS.map((s) => <Chip key={s} label={m.conditions[s]} on={f.condition === s} onPress={() => set('condition', s)} />)}</Row>{!!fe('condition') && <Txt size={13.5} tone="danger">{fe('condition')}</Txt>}</Col>
      </Section>

      <Section>
        <Col gap={6}>
          <Txt weight="600" size={15}>{m.damageQ}</Txt>
          <Row wrap><Chip label={m.damageNoneOpt} on={f.damage === 'none_known'} onPress={() => set('damage', 'none_known')} /><Chip label={m.damageHasOpt} on={f.damage === 'has'} onPress={() => set('damage', 'has')} /></Row>
          {!!fe('damage') && <Txt size={13.5} tone="danger">{fe('damage')}</Txt>}
        </Col>
        {f.damage === 'has' && <Field label={m.damageNote} value={f.damageNote} onChangeText={(v) => set('damageNote', v)} multiline maxLength={600} error={fe('damageNote')} />}
        <Col gap={6}>
          <Txt weight="600" size={15}>{m.matchesQ}</Txt>
          <Row wrap>
            <Chip label={m.mkExact} on={f.matchesKind === 'exact'} onPress={() => set('matchesKind', 'exact')} />
            <Chip label={m.mkApprox} on={f.matchesKind === 'approx'} onPress={() => set('matchesKind', 'approx')} />
            <Chip label={m.mkUnknown} on={f.matchesKind === 'unknown'} onPress={() => set('matchesKind', 'unknown')} />
          </Row>
          {!!fe('matchesKind') && <Txt size={13.5} tone="danger">{fe('matchesKind')}</Txt>}
        </Col>
        {!!f.matchesKind && f.matchesKind !== 'unknown' && <Field label={m.matchesN} value={f.matchesN} onChangeText={(v) => set('matchesN', v.replace(/\D/g, '').slice(0, 4))} keyboardType="number-pad" ltr error={fe('matchesN')} />}
        <Field label={m.descLabel} hint={m.descHint} value={f.description} onChangeText={(v) => set('description', v)} multiline maxLength={2000} error={fe('description')} />
      </Section>

      {missing && (
        <Notice tone="warn">{[m.missingTitle, ...missing.fields.map((k) => `• ${m.fieldNames[k] ?? k}`), ...(missing.photos.length ? [`• ${fill(m.missingPhotosLine, { list: missing.photos.map((a) => m.angles[a]).join(', ') })}`] : [])].join('\n')}</Notice>
      )}
      {!!err && <Notice tone="error">{err}</Notice>}
      {!!ok && <Notice tone="good">{ok}</Notice>}
      {!!id && <Btn kind="danger" label={m.remove} onPress={() => void remove()} />}
    </Screen>
  );
}
