// One listing: the five original photos, the approximate 360° view built from them, the facts the seller
// stated, and either the way to write to the seller or, for the owner, the controls of the listing.
import { useCallback, useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ANGLES, type Angle } from '@/legacy/shared/rackets';
import { ApiError, errorText, fill, useApp } from '../../../lib/app';
import { Avatar, Btn, C, Card, Chip, Col, Field, H1, H2, Loading, Notice, Row, Screen, Section, Small, Txt, useDir } from '../../../ui/kit';
import { PhotoStrip, ZoomModal } from '../../../ui/Gallery';
import Viewer360 from '../../../ui/Viewer360';
import { confirm, listingName, matchesText, price, StatusTag } from '../../../ui/market';
import { chatApi } from '@/features/chat';
import { marketApi, type Listing } from '@/features/market';
import { safetyApi } from '@/features/safety';

export default function ListingPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, x, locale } = useApp();
  const { row } = useDir();
  const m = x.market;
  const { width: win } = useWindowDimensions();
  const width = Math.min(win, 720) - 32;
  const [l, setL] = useState<Listing | null>(null);
  const [gone, setGone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [mode, setMode] = useState<'photos' | '360'>('photos');
  const [v3Fail, setV3Fail] = useState<string | null>(null);
  const [zoom, setZoom] = useState<Angle | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [contactErr, setContactErr] = useState<string | null>(null);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const [missing, setMissing] = useState<{ fields: string[]; photos: Angle[] } | null>(null);

  const load = useCallback(async () => {
    try { setL((await marketApi.listing(id)).listing); setGone(false); setErr(null); }
    catch (e) { if (e instanceof ApiError && e.status === 404) setGone(true); else setErr(errorText(e, t)); }
  }, [id, t]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (gone) return <Screen tabs title={m.title}><Notice tone="warn">{m.notFound}</Notice><Btn label={m.backToMarket} onPress={() => router.replace('/market')} /></Screen>;
  if (!l) return <Screen tabs title={m.title}>{err ? <><Notice tone="error">{err}</Notice><Btn label={t.retry} onPress={() => void load()} /></> : <Loading label={t.loading} />}</Screen>;

  const name = listingName(l, m.untitled);
  const all5 = ANGLES.every((a) => l.photos[a]);
  const act = async (what: 'publish' | 'sold' | 'unpublish') => {
    setBusy(what); setErr(null); setMissing(null);
    try { await marketApi.listingAct(l.id, what); await load(); }
    catch (e) {
      const d = e instanceof ApiError ? (e.data as { missingFields?: string[]; missingPhotos?: Angle[] } | undefined) : undefined;
      if (e instanceof ApiError && (e.code === 'incomplete' || e.code === 'photos_missing')) setMissing({ fields: d?.missingFields ?? [], photos: d?.missingPhotos ?? [] });
      else setErr(errorText(e, t, m.errors));
    } finally { setBusy(null); }
  };
  const unpublish = async () => { if (await confirm(m.unpublishTitle, m.unpublishBody, m.unpublish, t.cancel)) await act('unpublish'); };
  const remove = async () => {
    if (!(await confirm(m.removeTitle, m.removeBody, m.remove, t.cancel, true))) return;
    setBusy('remove');
    try { await marketApi.deleteListing(l.id); router.replace('/market/mine'); } catch (e) { setErr(errorText(e, t, m.errors)); setBusy(null); }
  };
  const send = async () => {
    setBusy('contact'); setContactErr(null);
    try {
      const r = await chatApi.chatDirect(l.seller.username, (msg ?? '').trim(), undefined, l.id);
      setMsg(null);
      router.push(`/chat/${r.id}`);
    } catch (e) { setContactErr(errorText(e, t, m.contactErrors)); } finally { setBusy(null); }
  };
  const report = async (reason: string) => {
    setBusy('report');
    try { await safetyApi.flag('listing', l.id, reason); setReported(true); setReporting(false); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(null); }
  };
  const fact = (label: string, value: string) => (
    <View key={label} style={{ flexDirection: row, justifyContent: 'space-between', gap: 12, paddingVertical: 7, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <Txt tone="muted" size={15}>{label}</Txt><Txt weight="600" size={15} style={{ flexShrink: 1 }}>{value}</Txt>
    </View>
  );
  const failText = v3Fail === 'context_lost' ? m.v3.failLost : v3Fail === 'photo_load_failed' || v3Fail === 'load' ? m.v3.failLoad : v3Fail === 'no_webgl' || v3Fail === 'no_canvas' ? m.v3.failDevice : m.v3.failPhotos;

  return (
    <Screen tabs title={name}>
      {l.mine && l.status === 'draft' && <Notice tone="warn">{m.previewBanner}</Notice>}
      {l.status === 'sold' && <Notice tone="warn">{m.soldNote}</Notice>}

      {all5 && (
        <View accessibilityRole="tablist" accessibilityLabel={m.v3.modes} style={{ flexDirection: row, backgroundColor: C.sunken, borderRadius: 99, padding: 4, gap: 4 }}>
          {(['photos', '360'] as const).map((k) => (
            <Pressable key={k} accessibilityRole="tab" accessibilityState={{ selected: mode === k }} testID={`mode-${k}`} onPress={() => { setMode(k); if (k === '360') setV3Fail(null); }} style={{ flex: 1, minHeight: 40, borderRadius: 99, alignItems: 'center', justifyContent: 'center', backgroundColor: mode === k ? C.card : 'transparent' }}>
              <Txt weight="700" tone={mode === k ? 'ink' : 'muted'}>{k === 'photos' ? m.v3.photos : m.v3.view360}</Txt>
            </Pressable>
          ))}
        </View>
      )}
      {mode === '360' && all5 && !v3Fail
        ? <Viewer360 listing={l} width={width} onOpenPhoto={setZoom} onUnavailable={setV3Fail} />
        : <>{mode === '360' && !!v3Fail && <Notice tone="warn">{failText}</Notice>}<PhotoStrip listing={l} width={width} name={name} onOpen={setZoom} /></>}

      <Col gap={4}>
        <Row style={{ justifyContent: 'space-between' }}><H1 style={{ flexShrink: 1 }}>{name}</H1><StatusTag status={l.status} /></Row>
        <Txt size={26} weight="800" num ltr style={{ textAlign: 'auto' }}>{price(l.priceIls, m.noPrice)}</Txt>
        {!!l.publishedAt && <Small>{fill(m.publishedOn, { date: new Date(l.publishedAt).toLocaleDateString(locale === 'he' ? 'he-IL' : 'en-GB') })}</Small>}
      </Col>

      <Section>
        <H2>{m.facts}</H2>
        <View>
          {fact(m.shape, l.shape ? m.shapes[l.shape] : m.notStated)}
          {fact(m.condition, l.condition ? m.conditions[l.condition] : m.notStated)}
          {fact(m.damage, l.damage === 'none_known' ? m.damageNone : l.damage === 'has' ? l.damageNote || m.damageHasOpt : m.notStated)}
          {fact(m.matches, matchesText(l, m))}
        </View>
      </Section>
      {!!l.description && <Section><H2>{m.description}</H2><Txt>{l.description}</Txt></Section>}

      <Pressable accessibilityRole="button" accessibilityLabel={fill(m.sellerProfile, { name: l.seller.name })} onPress={() => router.push(`/me/u/${l.seller.username}`)}>
        <Card style={{ flexDirection: row, alignItems: 'center' }}>
          <Avatar url={l.seller.avatarUrl} name={l.seller.name} size={44} />
          <View style={{ flex: 1 }}><Small>{l.mine ? m.yours : m.seller}</Small><Txt weight="700">{l.seller.name}</Txt></View>
        </Card>
      </Pressable>

      {!!err && <Notice tone="error">{err}</Notice>}
      {missing && (
        <Notice tone="warn">{[m.missingTitle, ...missing.fields.map((f) => `• ${m.fieldErrors[f] ?? m.fieldNames[f] ?? f}`), ...(missing.photos.length ? [`• ${fill(m.missingPhotosLine, { list: missing.photos.map((a) => m.angles[a]).join(', ') })}`] : [])].join('\n')}</Notice>
      )}

      {l.mine ? (
        <Col>
          {l.status === 'draft' && <Btn kind="primary" label={m.publish} busy={busy === 'publish'} onPress={() => void act('publish')} />}
          <Btn label={m.edit} icon="create-outline" onPress={() => router.push(`/market/edit/${l.id}`)} />
          {l.status === 'published' && <Btn label={m.markSold} busy={busy === 'sold'} onPress={() => void act('sold')} />}
          {l.status === 'sold' && <Btn label={m.relist} busy={busy === 'publish'} onPress={() => void act('publish')} />}
          {l.status !== 'draft' && <Btn label={m.unpublish} busy={busy === 'unpublish'} onPress={() => void unpublish()} />}
          <Btn kind="danger" label={m.remove} busy={busy === 'remove'} onPress={() => void remove()} />
        </Col>
      ) : (
        <Col>
          {l.status === 'published' && (msg === null
            ? <Btn kind="primary" icon="chatbubble-ellipses-outline" label={m.contact} onPress={() => { setMsg(fill(m.contactDefault, { name })); setContactErr(null); }} />
            : (
              <Card>
                <Field label={m.contactLabel} value={msg} onChangeText={setMsg} multiline maxLength={1000} autoFocus />
                <Small>{m.contactNote}</Small>
                {!!contactErr && <Notice tone="error">{contactErr}</Notice>}
                <Row><Btn kind="primary" label={m.contactSend} busy={busy === 'contact'} disabled={!msg.trim()} style={{ flex: 1 }} onPress={() => void send()} /><Btn label={t.cancel} onPress={() => setMsg(null)} /></Row>
              </Card>
            ))}
          {reported ? <Notice tone="good">{m.reported}</Notice> : reporting ? (
            <Card>
              <H2>{m.reportTitle}</H2><Small>{m.reportHint}</Small>
              <Row wrap>{Object.entries(x.post.reasons).map(([k, label]) => <Chip key={k} label={label} disabled={busy === 'report'} onPress={() => void report(k)} />)}</Row>
              <Btn kind="ghost" label={t.cancel} onPress={() => setReporting(false)} />
            </Card>
          ) : <Btn kind="ghost" small label={m.report} onPress={() => setReporting(true)} />}
        </Col>
      )}
      <Small>{m.disclaimer}</Small>
      <ZoomModal listing={l} name={name} at={zoom} onClose={() => setZoom(null)} />
    </Screen>
  );
}
