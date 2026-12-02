// Conversations: message requests and group invitations first, then everything else by last activity.
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { ConvItem } from '../../../../../web/src/client/api';
import { api, errorText, fill, useApp } from '../../../lib/app';
import { Avatar, Btn, C, Empty, H1, H2, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { TopBar } from '../../../ui/TopBar';

export const convTitle = (c: Pick<ConvItem, 'kind' | 'title' | 'peer'>, deleted: string) => (c.kind === 'group' ? c.title : c.peer?.name ?? c.peer?.username ?? deleted);

export default function Chats() {
  const { t, x, locale } = useApp();
  const ch = x.chat;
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
  const pending = (items ?? []).filter((c) => c.state !== 'active');
  const active = (items ?? []).filter((c) => c.state === 'active');
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar />
      <Screen tabs refreshing={busy && items !== null} onRefresh={() => void load()}>
        <Row><H1 style={{ flex: 1 }}>{ch.title}</H1><Btn kind="primary" small icon="create-outline" label={ch.newChat} onPress={() => router.push('/chat/new')} /></Row>
        {!!err && <Notice tone="error">{err}</Notice>}
        {items === null && !err ? <Loading label={t.loading} /> : items && items.length === 0 ? <Empty>{ch.empty}</Empty> : (
          <>
            {pending.length > 0 && <View><H2>{ch.requests}</H2>{pending.map(line)}</View>}
            <View>{active.map(line)}</View>
          </>
        )}
      </Screen>
    </View>
  );
}
