// Accounts I blocked, with a way to unblock each.
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { errorText, fill, useApp } from '../../../lib/app';
import { Avatar, Btn, C, Section, Empty, Loading, Notice, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { confirm } from '../../../ui/market';
import { safetyApi } from '@/features/safety';

export default function Blocked() {
  const { t, x } = useApp();
  const s = x.settings;
  const { row } = useDir();
  const [list, setList] = useState<{ username: string; name: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setList((await safetyApi.blocks()).blocked); setErr(null); } catch (e) { setErr(errorText(e, t)); }
  }, [t]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const unblock = async (u: { username: string; name: string }) => {
    if (!(await confirm(fill(x.social.unblockTitle, { name: u.name }), x.social.unblockBody, x.social.unblock, t.cancel))) return;
    setBusy(true); setErr(null);
    try { await safetyApi.block(u.username, false); setList((old) => old?.filter((o) => o.username !== u.username) ?? null); } catch (e) { setErr(errorText(e, t, x.social.errors)); } finally { setBusy(false); }
  };
  return (
    <Screen tabs title={s.blockedTitle} onRefresh={() => void load()} refreshing={false}>
      {!!err && <Notice tone="error">{err}</Notice>}
      {!list && !err ? <Loading label={t.loading} /> : list && list.length === 0 ? <Empty>{s.noBlocked}</Empty> : list && (
        <Section style={{ gap: 0, paddingBottom: 0, borderBottomWidth: 0 }}>
          {list.map((u) => (
            <View key={u.username} style={{ flexDirection: row, alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <Avatar url={null} name={u.name} size={38} />
              <View style={{ flex: 1 }}>
                <Txt weight="600" numberOfLines={1}>{u.name}</Txt>
                <Small ltr>@{u.username}</Small>
              </View>
              <Btn small label={x.social.unblock} disabled={busy} onPress={() => void unblock(u)} />
            </View>
          ))}
        </Section>
      )}
    </Screen>
  );
}
