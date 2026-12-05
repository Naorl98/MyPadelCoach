// One conversation: messages, shared clips and listings, game cards, and the composer above the keyboard.
// A venue community also pins the venue's card on top: its details, quick actions and the community menu.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { FlatList, Pressable, ScrollView, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { utcToIsrael } from '@/legacy/shared/time';
import { errorText, fill, media, useApp } from '../../../lib/app';
import { LOCAL } from '../../../lib/strings';
import { Btn, C, Card, IconBtn, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { confirm, price } from '../../../ui/market';
import { VenueActions, VenueDetails, VenueReport, membersText } from '../../../ui/venue';
import { convTitle } from './index';
import { chatApi, type ConvInfo, type Game, type Msg } from '@/features/chat';
import { venuesApi } from '@/features/venues';

export const gameWhen = (ms: number) => { const s = utcToIsrael(ms); return `${s.slice(8, 10)}/${s.slice(5, 7)} ${s.slice(11)}`; };

export default function Conversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, x, locale } = useApp();
  const ch = x.chat, g = x.game, v = x.venue;
  const { row, rtl } = useDir();
  const [info, setInfo] = useState<ConvInfo | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [games, setGames] = useState<Record<string, Game>>({});
  const [more, setMore] = useState(false);
  const [peerState, setPeerState] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [details, setDetails] = useState(false);
  const [menu, setMenu] = useState(false);
  const cursor = useRef({ last: 0, gsince: 0, loaded: false, busy: false });
  const list = useRef<ComponentRef<typeof FlatList<Msg>>>(null);
  const deleted = locale === 'he' ? 'חשבון שנמחק' : 'Deleted account';

  const merge = useCallback((gs: Game[]) => { if (gs.length) setGames((old) => ({ ...old, ...Object.fromEntries(gs.map((v) => [v.id, v])) })); }, []);
  const loadInfo = useCallback(async () => {
    try { setInfo(await chatApi.chat(id)); } catch (e) { if ((e as { status?: number }).status === 404) setGone(true); else setErr(errorText(e, t, ch.errors)); }
  }, [id, t, ch.errors]);
  const canRead = !!info && (info.state === 'active' || (info.state === 'requested' && info.kind === 'direct'));
  const poll = useCallback(async () => {
    const c = cursor.current;
    if (c.busy) return;
    c.busy = true;
    try {
      const first = !c.loaded;
      const r = await chatApi.chatMessages(id, first ? '' : `?after=${c.last}&gsince=${c.gsince}`);
      c.loaded = true; c.gsince = r.now;
      setPeerState(r.peerState);
      merge(r.games);
      if (first) setMore(r.more);
      if (r.messages.length) {
        c.last = r.messages[r.messages.length - 1].id;
        setMsgs((old) => [...old, ...r.messages.filter((m) => !old.some((o) => o.id === m.id))]);
        if (r.state === 'active') chatApi.chatRead(id, c.last).catch(() => undefined);
        setTimeout(() => list.current?.scrollToEnd({ animated: !first }), 60);
      }
    } catch (e) { if ((e as { status?: number }).status === 404) setGone(true); }
    c.busy = false;
  }, [id, merge]);

  useFocusEffect(useCallback(() => { void loadInfo(); }, [loadInfo]));
  // messages are requested only while this conversation is on screen
  useFocusEffect(useCallback(() => {
    if (!canRead || gone) return;
    void poll();
    const timer = setInterval(() => void poll(), 4000);
    return () => clearInterval(timer);
  }, [canRead, gone, poll]));
  useEffect(() => { cursor.current = { last: 0, gsince: 0, loaded: false, busy: false }; setMsgs([]); setGames({}); }, [id]);

  const older = async () => {
    if (!msgs.length) return;
    try { const r = await chatApi.chatMessages(id, `?before=${msgs[0].id}`); merge(r.games); setMore(r.more); setMsgs((old) => [...r.messages, ...old]); } catch (e) { setErr(errorText(e, t, ch.errors)); }
  };
  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true); setErr(null);
    try { await chatApi.chatSend(id, { body }); setText(''); await poll(); } catch (e) { setErr(errorText(e, t, { ...v.errors, ...ch.errors })); if ((e as { code?: string }).code === 'venue_closed') void loadInfo(); } finally { setBusy(false); }
  };
  const answer = async (accept: boolean) => {
    setBusy(true);
    try { await chatApi.chatAnswer(id, accept); if (accept) await loadInfo(); else router.back(); } catch (e) { setErr(errorText(e, t, ch.errors)); } finally { setBusy(false); }
  };
  const act = async (gm: Game, what: 'join' | 'leave' | 'cancel') => {
    if (what === 'cancel' && !(await confirm(g.cancel, g.cancelConfirm, g.cancel, t.cancel, true))) return;
    try { merge([(await chatApi.gameAct(gm.id, what)).game]); setErr(null); } catch (e) { setErr(errorText(e, t, g.errors)); }
  };

  const venue = info?.kind === 'group' ? info.venue ?? null : null;
  const propose = () => router.push({ pathname: '/chat/game', params: { conv: id, ...(venue ? { venue: venue.name } : {}) } });
  const mute = async () => {
    if (!venue || !info) return;
    try { const r = await venuesApi.venueMute(venue.id, !info.muted); setInfo({ ...info, muted: r.muted }); setErr(null); } catch (e) { setErr(errorText(e, t, v.errors)); }
  };
  const leaveCommunity = async () => {
    if (!venue || !(await confirm(v.leave, v.leaveConfirm, v.leave, t.cancel, true))) return;
    try { await venuesApi.venueLeave(venue.id); router.dismissTo('/chat'); } catch (e) { setErr(errorText(e, t, v.errors)); }
  };

  const gameCard = (gm: Game) => {
    const past = gm.startsAt < Date.now();
    // the server names the state; an older server leaves it to the fields it always sent
    const state = gm.state ?? (gm.status === 'cancelled' ? 'cancelled' : past ? 'expired' : gm.left === 0 ? 'full' : 'open');
    const live = gm.state ? state === 'open' || state === 'full' : gm.status === 'open' && !past;
    return (
      <Card style={{ gap: 6, alignSelf: 'stretch' }}>
        <Txt weight="700">{gm.court.name}{gm.court.city ? `, ${gm.court.city}` : ''}{gm.courtNo ? ` · ${fill(v.courtNoShort, { n: gm.courtNo })}` : ''}</Txt>
        <Txt tone="accent" weight="700" ltr num style={{ textAlign: rtl ? 'right' : 'left' }}>{gameWhen(gm.startsAt)}</Txt>
        <Small>{g.israelTime} · {fill(g.organizer, { name: gm.organizer.name ?? gm.organizer.username ?? deleted })}</Small>
        {!!gm.level && <Small tone="ink">{fill(v.levelShort, { level: gm.level })}</Small>}
        {!!gm.note && <Txt size={14.5}>{gm.note}</Txt>}
        <Small>{gm.players.map((p) => p.name ?? p.username ?? deleted).join(', ')}</Small>
        <Small tone={state === 'cancelled' ? 'danger' : 'muted'}>{state === 'cancelled' ? g.cancelled : state === 'expired' ? (gm.state ? v.expired : g.past) : state === 'full' ? g.full : gm.left === 1 ? g.left1 : fill(g.left, { n: gm.left })}</Small>
        {live && <Small>{g.purpose}</Small>}
        {live && (
          <Row wrap>
            {gm.joined ? <Btn small label={g.leave} onPress={() => void act(gm, 'leave')} /> : gm.left > 0 ? <Btn small kind="primary" label={g.join} onPress={() => void act(gm, 'join')} /> : null}
            {gm.isOrganizer && <Btn small label={g.edit} onPress={() => router.push({ pathname: '/chat/game', params: { conv: id, game: gm.id, courtId: gm.court.id, courtName: gm.court.name, at: utcToIsrael(gm.startsAt), capacity: String(gm.capacity), note: gm.note, ...(venue ? { venue: venue.name, courtNo: gm.courtNo ?? '', level: gm.level ?? '' } : {}) } })} />}
            {gm.isOrganizer && <Btn small kind="danger" label={g.cancel} onPress={() => void act(gm, 'cancel')} />}
          </Row>
        )}
      </Card>
    );
  };
  const bubble = (m: Msg) => {
    const name = m.author.name ?? m.author.username ?? deleted;
    if (m.kind === 'system') return <Small center style={{ paddingVertical: 4 }}>{fill(ch.system[m.body as keyof typeof ch.system] ?? '', { name })}</Small>;
    const mine = m.mine;
    // my messages sit on the trailing side: left in Hebrew, right in English
    const side = mine ? (rtl ? 'flex-start' : 'flex-end') : (rtl ? 'flex-end' : 'flex-start');
    const game = m.kind === 'game' && m.gameId ? games[m.gameId] : undefined;
    return (
      <View style={{ alignSelf: m.kind === 'game' ? 'stretch' : side, maxWidth: m.kind === 'game' ? '100%' : '84%', gap: 3 }}>
        {info?.kind === 'group' && !mine && <Small>{name}</Small>}
        {m.hidden ? <Small style={{ fontStyle: 'italic' }}>{ch.hidden}</Small> : game ? gameCard(game) : (
          <View style={{ backgroundColor: mine ? C.accent : C.card, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8, gap: 8, borderWidth: mine ? 0 : 1, borderColor: C.line }}>
            {m.post && (m.post.unavailable ? <Txt size={14} tone={mine ? 'onAccent' : 'muted'}>{ch.postGone}</Txt> : (
              <Pressable accessibilityRole="button" accessibilityLabel={ch.openPost} onPress={() => router.push(`/feed/post/${m.post?.id}`)} style={{ gap: 6 }}>
                {!!m.post.posterUrl && <Image source={media(m.post.posterUrl)} style={{ width: 200, height: 130, borderRadius: 8, backgroundColor: C.black }} contentFit="cover" />}
                <Txt size={13.5} tone={mine ? 'onAccent' : 'muted'}>{fill(ch.by, { name: m.post.author ?? deleted })}</Txt>
                {!!m.post.caption && <Txt size={14.5} tone={mine ? 'onAccent' : 'ink'} numberOfLines={2}>{m.post.caption}</Txt>}
              </Pressable>
            ))}
            {m.listing && (m.listing.unavailable ? <Txt size={14} tone={mine ? 'onAccent' : 'muted'}>{x.market.notFound}</Txt> : (
              <Pressable accessibilityRole="button" onPress={() => router.push(`/market/${(m.listing as { id: string }).id}`)} style={{ flexDirection: row, gap: 10, alignItems: 'center' }}>
                {!!m.listing.photoUrl && <Image source={media(m.listing.photoUrl)} style={{ width: 56, height: 56, borderRadius: 8, backgroundColor: C.sunken }} contentFit="cover" />}
                <View style={{ gap: 2, flexShrink: 1 }}>
                  <Txt weight="700" tone={mine ? 'onAccent' : 'ink'} numberOfLines={1}>{`${m.listing.brand} ${m.listing.model}`.trim()}</Txt>
                  {m.listing.priceIls !== null && <Txt size={14} tone={mine ? 'onAccent' : 'ink'} weight="700" num>{price(m.listing.priceIls, '')}</Txt>}
                </View>
              </Pressable>
            ))}
            {!!m.body && <Txt tone={mine ? 'onAccent' : 'ink'} selectable>{m.body}</Txt>}
          </View>
        )}
      </View>
    );
  };

  const title = info ? convTitle(info, deleted) : '';
  const closed = !!venue?.closed;
  const canWrite = !!info && !gone && (info.state === 'active') && !(info.kind === 'direct' && info.peer?.blocked) && !closed;
  const composer = canWrite ? (
    <View style={{ flexDirection: row, gap: 8, alignItems: 'flex-end' }}>
      <TextInput value={text} onChangeText={setText} placeholder={ch.write} placeholderTextColor={C.muted} multiline maxLength={1000} accessibilityLabel={ch.write}
        style={{ flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, color: C.ink, paddingHorizontal: 16, paddingVertical: 10, fontSize: 16, textAlign: rtl ? 'right' : 'left' }} />
      <View style={rtl ? { transform: [{ scaleX: -1 }] } : undefined}><IconBtn name="send" label={ch.send} color={text.trim() ? C.accent : C.muted} onPress={() => void send()} /></View>
    </View>
  ) : closed && info?.state === 'active' && !gone ? <Small center>{v.closedNote}</Small> : undefined;
  const place = venue ? [venue.city, venue.address].filter(Boolean).join(' · ') : '';

  return (
    <Screen tabs title={title} scroll={false} footer={composer}
      right={info && !gone ? <Row gap={2}>{info.state === 'active' && !venue && <IconBtn name="tennisball-outline" label={g.create} onPress={propose} />}{venue && info.state === 'active'
        ? <IconBtn name="ellipsis-vertical" label={LOCAL[locale].venue.communityMenu} onPress={() => setMenu((on) => !on)} />
        : <IconBtn name="information-circle-outline" label={ch.info} onPress={() => router.push({ pathname: '/chat/info', params: { id } })} />}</Row> : undefined}>
      {gone ? <Notice tone="warn">{ch.errors.not_found}</Notice> : !info ? (err ? <Notice tone="error">{err}</Notice> : <Loading label={t.loading} />) : (
        <>
          {info.state === 'requested' && (
            <View style={{ padding: 12, gap: 8, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <Txt>{fill(ch.requestBanner, { name: title })}</Txt>
              <Row><Btn small kind="primary" busy={busy} label={ch.accept} onPress={() => void answer(true)} /><Btn small label={ch.decline} onPress={() => void answer(false)} /></Row>
            </View>
          )}
          {info.state === 'invited' && (
            <View style={{ padding: 12, gap: 8 }}>
              <Txt>{fill(ch.inviteBanner, { name: info.inviter ?? '', title: info.title, n: info.membersCount })}</Txt>
              <Row><Btn small kind="primary" busy={busy} label={ch.join} onPress={() => void answer(true)} /><Btn small label={ch.decline} onPress={() => void answer(false)} /></Row>
            </View>
          )}
          {info.kind === 'direct' && info.state === 'active' && peerState === 'requested' && <View style={{ padding: 12 }}><Small>{ch.pending}</Small></View>}
          {info.kind === 'direct' && info.peer?.blocked && <View style={{ padding: 12 }}><Small>{ch.blockedByMe}</Small></View>}
          {!!venue && info.state === 'active' && (
            <View style={{ paddingHorizontal: 12, paddingVertical: 10, gap: 8, backgroundColor: C.card, borderBottomWidth: 1, borderBottomColor: C.line }} testID="venue-card">
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: details }} accessibilityLabel={`${venue.name}. ${details ? v.hideDetails : v.details}`} onPress={() => setDetails((on) => !on)} style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
                <Ionicons name="location-outline" size={20} color={C.accent} />
                <View style={{ flex: 1 }}>
                  <Txt weight="700" numberOfLines={1}>{venue.name}</Txt>
                  {!!place && <Small numberOfLines={1}>{place}</Small>}
                </View>
                <Small tone="accent">{details ? v.hideDetails : v.details}</Small>
                <Ionicons name={details ? 'chevron-up' : 'chevron-down'} size={18} color={C.accent} />
              </Pressable>
              <VenueActions venue={venue} onPropose={closed ? undefined : propose} />
              {!closed && <Small>{v.proposeHint}</Small>}
              {menu && (
                <View style={{ gap: 8, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }} testID="community-menu">
                  <Small>{membersText(v, info.membersCount)}</Small>
                  <Row wrap>
                    <Btn small icon={info.muted ? 'notifications-outline' : 'notifications-off-outline'} label={info.muted ? v.unmute : v.mute} onPress={() => void mute()} />
                    <Btn small icon="people-outline" label={LOCAL[locale].venue.membersList} onPress={() => { setMenu(false); router.push({ pathname: '/chat/info', params: { id } }); }} />
                    <Btn small kind="danger" label={v.leave} onPress={() => void leaveCommunity()} />
                  </Row>
                </View>
              )}
              {details && (
                <ScrollView style={{ maxHeight: 300 }} contentContainerStyle={{ gap: 10, paddingBottom: 4 }} keyboardShouldPersistTaps="handled">
                  <VenueDetails venue={venue} />
                  <VenueReport venueId={venue.id} />
                </ScrollView>
              )}
            </View>
          )}
          {!!err && <View style={{ paddingHorizontal: 12 }}><Notice tone="error">{err}</Notice></View>}
          <FlatList ref={list} data={msgs} keyExtractor={(m) => String(m.id)} renderItem={({ item }) => bubble(item)} style={{ flex: 1 }}
            contentContainerStyle={{ padding: 12, gap: 8 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive"
            ListHeaderComponent={more ? <Btn small kind="ghost" label={ch.older} onPress={() => void older()} /> : undefined} />
        </>
      )}
    </Screen>
  );
}
