// Devices signed in to my account: end one of the others, or all of them at once.
import { useCallback, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { SessionItem } from '../../../../../web/src/client/api';
import { api, errorText, fill, useApp } from '../../../lib/app';
import { Btn, C, Section, Loading, Notice, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { confirm } from '../../../ui/market';
import { deviceLabel, Tag } from '../../../ui/profileParts';

export default function Sessions() {
  const { t, x, locale } = useApp();
  const s = x.settings;
  const { row } = useDir();
  const [list, setList] = useState<SessionItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setList((await api.sessions()).sessions); setErr(null); } catch (e) { setErr(errorText(e, t)); }
  }, [t]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const name = (d: SessionItem) => deviceLabel(d.label) ?? s.unknownDevice;
  const when = (ms: number) => { try { return new Date(ms).toLocaleString(locale === 'he' ? 'he-IL' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' }); } catch { return new Date(ms).toISOString().slice(0, 16).replace('T', ' '); } };
  const end = async (d: SessionItem | 'others') => {
    const ok = d === 'others' ? await confirm(s.endOthersTitle, s.endOthersBody, s.endOthers, t.cancel, true) : await confirm(fill(s.endSessionTitle, { name: name(d) }), s.endSessionBody, s.endSession, t.cancel, true);
    if (!ok) return;
    setBusy(true); setErr(null); setNote(null);
    try {
      const id = d === 'others' ? 'others' : d.id;
      await api.endSession(id);
      setList((old) => old?.filter((o) => (id === 'others' ? o.current : o.id !== id)) ?? null);
      if (id === 'others') setNote(s.endOthersDone);
    } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };
  const sorted = list ? [...list].sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt - a.lastSeenAt) : null;
  const others = sorted?.filter((d) => !d.current) ?? [];
  return (
    <Screen tabs title={s.sessionsTitle} onRefresh={() => void load()} refreshing={false}>
      <Small>{s.sessionsHint}</Small>
      {!!err && <Notice tone="error">{err}</Notice>}
      {!!note && <Notice tone="good">{note}</Notice>}
      {!sorted && !err && <Loading label={t.loading} />}
      {sorted && (
        <Section style={{ gap: 0, paddingBottom: 0, borderBottomWidth: 0 }}>
          {sorted.map((d) => (
            <View key={d.id} testID={d.current ? 'session-current' : 'session-other'} style={{ flexDirection: row, alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <View style={{ flex: 1, gap: 3 }}>
                <View style={{ flexDirection: row, alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Txt weight="700">{name(d)}</Txt>
                  {d.current && <Tag>{s.thisDevice}</Tag>}
                </View>
                <Small>{fill(s.lastSeen, { t: when(d.lastSeenAt) })}</Small>
                <Small>{fill(s.signedIn, { t: when(d.createdAt) })}</Small>
              </View>
              {!d.current && <Btn small label={s.endSession} disabled={busy} onPress={() => void end(d)} />}
            </View>
          ))}
        </Section>
      )}
      {sorted && others.length === 0 && <Small>{s.onlyThis}</Small>}
      {sorted && others.length > 0 && <Btn kind="danger" label={s.endOthers} disabled={busy} testID="end-others" onPress={() => void end('others')} />}
      {sorted && <Small>{s.currentHint}</Small>}
    </Screen>
  );
}
