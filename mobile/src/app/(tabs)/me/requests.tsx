// Follow requests waiting for my answer (a private profile approves each follower).
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { errorText, useApp } from '../../../lib/app';
import { Avatar, Btn, C, Section, Empty, Loading, Notice, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { profileApi, type FollowRequest } from '@/features/profile';

export default function Requests() {
  const { t, x, refresh } = useApp();
  const s = x.settings;
  const { row } = useDir();
  const [list, setList] = useState<FollowRequest[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setList((await profileApi.followRequests()).requests); setErr(null); } catch (e) { setErr(errorText(e, t, x.social.errors)); }
  }, [t, x]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const answer = async (u: FollowRequest, accept: boolean) => {
    setBusy(true); setErr(null);
    try { await profileApi.answerFollowRequest(u.username, accept); setList((old) => old?.filter((o) => o.username !== u.username) ?? null); void refresh(); } catch (e) { setErr(errorText(e, t, x.social.errors)); } finally { setBusy(false); }
  };
  return (
    <Screen tabs title={s.requestsTitle} onRefresh={() => void load()} refreshing={false}>
      <Small>{s.requestsHint}</Small>
      {!!err && <Notice tone="error">{err}</Notice>}
      {!list && !err ? <Loading label={t.loading} /> : list && list.length === 0 ? <Empty>{s.noRequests}</Empty> : list && (
        <Section style={{ gap: 0, paddingBottom: 0, borderBottomWidth: 0 }}>
          {list.map((u) => (
            <View key={u.username} style={{ gap: 8, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <Pressable accessibilityRole="button" onPress={() => router.push(`/me/u/${u.username}`)} style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
                <Avatar url={u.avatarUrl} name={u.name} size={40} />
                <View style={{ flex: 1 }}>
                  <Txt weight="600" numberOfLines={1}>{u.name}</Txt>
                  <Small ltr>@{u.username}</Small>
                </View>
              </Pressable>
              <View style={{ flexDirection: row, gap: 8 }}>
                <Btn small kind="primary" label={s.accept} disabled={busy} onPress={() => void answer(u, true)} />
                <Btn small label={s.decline} disabled={busy} onPress={() => void answer(u, false)} />
              </View>
            </View>
          ))}
        </Section>
      )}
    </Screen>
  );
}
