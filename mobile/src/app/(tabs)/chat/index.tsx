// Conversations: message requests and group invitations first, then the venue communities the member joined
// (with the way into the directory), then everything else by last activity.
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import type { ConvItem } from '../../../../../web/src/client/api';
import { api, errorText, fill, useApp } from '../../../lib/app';
import { Avatar, Btn, C, Empty, H1, H2, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { TopBar } from '../../../ui/TopBar';
import { VenueMark } from '../../../ui/venue';

export const convTitle = (c: Pick<ConvItem, 'kind' | 'title' | 'peer'>, deleted: string) => (c.kind === 'group' ? c.title : c.peer?.name ?? c.peer?.username ?? deleted);

export default function Chats() {
  const { t, x, locale } = useApp();
  const ch = x.chat, v = x.venue;
  const { row } = useDir();
  const [items, setItems] = useState<ConvItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    try { setItems((await api.chats()).conversations); setErr(null); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  }, [t]);
  useFocusEffect(useCallback(() => { void load(); const id = setInterval(load, 15000); return () => clearInterval(id); }, [load]));

  const deleted = locale === 'he' ? 'חשבון שנמחק' : 'Deleted account';
  const last = (c: ConvItem) => {
    if (c.state === 'requested') return ch.requestFrom;
    if (c.state === 'invited') return fill(ch.inviteFrom, { name: c.inviter ?? '' });
    if (!c.last) return '';
    const body = c.last.kind === 'post' ? ch.lastPost : c.last.kind === 'game' ? ch.lastGame : c.last.kind === 'system' ? ch.lastSystem : c.last.body;
    return (c.last.mine && c.last.kind !== 'system' ? ch.you : '') + body;
  };
  const line = (c: ConvItem) => (
    <Pressable key={c.id} accessibilityRole="button" onPress={() => router.push(`/chat/${c.id}`)} style={({ pressed }) => [{ flexDirection: row, alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line }, pressed && { opacity: 0.7 }]}>
      <Avatar url={null} name={convTitle(c, deleted)} size={46} />
      <View style={{ flex: 1, gap: 2 }}>
        <Txt weight="700" numberOfLines={1}>{convTitle(c, deleted)}</Txt>
        <Small numberOfLines={1} tone={c.state === 'active' ? 'muted' : 'lime'}>{last(c)}</Small>
      </View>
      {c.kind === 'group' && c.members !== null && <Small>{fill(ch.membersN, { n: c.members })}</Small>}
      {c.unread > 0 && <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}><Txt size={12} weight="800" tone="onLime">{c.unread}</Txt></View>}
    </Pressable>
  );
  const community = (c: ConvItem) => {
    const venue = c.venue;
    if (!venue) return null;
    return (
      <Pressable key={c.id} accessibilityRole="button" testID={`community-${venue.id}`} onPress={() => router.push(`/chat/${c.id}`)} style={({ pressed }) => [{ flexDirection: row, alignItems: 'center', gap: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line }, pressed && { opacity: 0.7 }]}>
        <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: C.raised, borderWidth: 1, borderColor: C.line, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="location" size={22} color={C.lime} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <Txt weight="700" numberOfLines={1}>{venue.name}</Txt>
          <Row gap={6} wrap>
            {!!venue.city && <Small numberOfLines={1}>{venue.city}</Small>}
            {venue.closed && <VenueMark icon="lock-closed" tone="warn">{v.closed}</VenueMark>}
            {!!c.muted && <VenueMark icon="notifications-off-outline">{v.muted}</VenueMark>}
          </Row>
        </View>
        {c.unread > 0 && <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: c.muted ? C.raised : C.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}><Txt size={12} weight="800" tone={c.muted ? 'muted' : 'onLime'}>{c.unread}</Txt></View>}
      </Pressable>
    );
  };
  const pending = (items ?? []).filter((c) => c.state !== 'active');
  const communities = (items ?? []).filter((c) => c.state === 'active' && !!c.venue);
  const active = (items ?? []).filter((c) => c.state === 'active' && !c.venue);
  const venues = (
    <View testID="communities">
      <Row><H2 style={{ flex: 1 }}>{v.title}</H2><Btn small icon="search-outline" label={v.directory} testID="open-venues" onPress={() => router.push('/chat/venues')} /></Row>
      {communities.length === 0 ? <Small style={{ paddingVertical: 8 }}>{v.noneJoined}</Small> : communities.map(community)}
    </View>
  );
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar />
      <Screen tabs refreshing={busy && items !== null} onRefresh={() => void load()}>
        <Row><H1 style={{ flex: 1 }}>{ch.title}</H1><Btn kind="primary" small icon="create-outline" label={ch.newChat} onPress={() => router.push('/chat/new')} /></Row>
        {!!err && <Notice tone="error">{err}</Notice>}
        {items === null && !err ? <Loading label={t.loading} /> : (
          <>
            {pending.length > 0 && <View><H2>{ch.requests}</H2>{pending.map(line)}</View>}
            {venues}
            {items !== null && pending.length + active.length === 0 ? (communities.length === 0 ? <Empty>{ch.empty}</Empty> : null) : <View>{active.map(line)}</View>}
          </>
        )}
      </Screen>
    </View>
  );
}
