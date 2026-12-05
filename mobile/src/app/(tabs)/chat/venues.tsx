// The directory of venue communities ("קהילות מגרשים"): search by name or city, filter by city or by the ones
// already joined, and suggest a venue that is missing. Everything comes from the app's own list of venues.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { Court, VenueListItem } from '../../../../../web/src/client/api';
import { api, errorText, useApp } from '../../../lib/app';
import { Btn, C, Card, Chip, Empty, Field, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { VenueMark, communityLine } from '../../../ui/venue';

interface Found { venues: VenueListItem[]; cities: { city: string; n: number }[]; suggested: Court[] }

export default function Venues() {
  const { t, x } = useApp();
  const v = x.venue;
  const { row } = useDir();
  const [q, setQ] = useState('');
  const [city, setCity] = useState('');
  const [joined, setJoined] = useState(false);
  const [data, setData] = useState<Found | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [focus, setFocus] = useState(0);
  const first = useRef(true);
  const [form, setForm] = useState(false);
  const [name, setName] = useState('');
  const [sCity, setSCity] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // coming back (after joining, say) asks again
  useFocusEffect(useCallback(() => { setFocus((n) => n + 1); }, []));
  useEffect(() => {
    if (!focus) return;
    let live = true;
    const id = setTimeout(() => {
      api.venues(q.trim(), city, joined).then((r) => { if (live) { setData(r); setErr(null); } }, (e) => { if (live) setErr(errorText(e, t, v.errors)); });
    }, first.current ? 0 : 300);
    first.current = false;
    return () => { live = false; clearTimeout(id); };
  }, [q, city, joined, focus, t, v.errors]);

  const suggest = async () => {
    setBusy(true); setMsg(null);
    try {
      const r = await api.venueSuggest(name.trim(), sCity.trim() || undefined, note.trim() || undefined);
      setMsg(r.existing ? { ok: false, text: v.suggestExists } : { ok: true, text: v.suggestThanks });
      if (!r.existing) { setName(''); setSCity(''); setNote(''); setForm(false); }
      setFocus((n) => n + 1);
    } catch (e) { setMsg({ ok: false, text: errorText(e, t, v.errors) }); } finally { setBusy(false); }
  };

  const item = (it: VenueListItem) => {
    const c = it.community;
    const place = [it.city, it.address].filter(Boolean).join(' · ');
    return (
      <Pressable key={it.id} accessibilityRole="button" testID={`venue-${it.id}`} onPress={() => (c.joined && c.id ? router.push(`/chat/${c.id}`) : router.push({ pathname: '/chat/venue', params: { id: it.id } }))}
        style={({ pressed }) => [{ flexDirection: row, alignItems: 'center', gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: C.line }, pressed && { opacity: 0.7 }]}>
        <View style={{ flex: 1, gap: 3 }}>
          <Row wrap gap={6}>
            <Txt weight="700">{it.name}</Txt>
            {c.joined && <VenueMark icon="checkmark" tone="lime">{v.joined}</VenueMark>}
            {it.closed && <VenueMark icon="lock-closed" tone="warn">{v.closed}</VenueMark>}
          </Row>
          {!!place && <Small numberOfLines={1}>{place}</Small>}
          <Small>{communityLine(v, c)}</Small>
        </View>
        {c.unread > 0 && <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}><Txt size={12} weight="800" tone="onLime">{c.unread}</Txt></View>}
      </Pressable>
    );
  };

  return (
    <Screen tabs title={v.title}>
      <Small>{v.lede}</Small>
      <Field label={v.search} value={q} onChangeText={setQ} autoCorrect={false} autoCapitalize="none" returnKeyType="search" testID="venue-search" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ flexDirection: row, gap: 8 }}>
        <Chip label={v.mine} on={joined} onPress={() => setJoined((on) => !on)} />
        <Chip label={v.allCities} on={!city} onPress={() => setCity('')} />
        {(data?.cities ?? []).map((c) => <Chip key={c.city} label={c.city} on={city === c.city} onPress={() => setCity(city === c.city ? '' : c.city)} />)}
      </ScrollView>
      {!!err && <Notice tone="error">{err}</Notice>}
      {data === null ? (err ? null : <Loading label={t.loading} />) : data.venues.length === 0 ? <Empty>{joined && !q.trim() && !city ? v.noneJoined : v.none}</Empty> : <View>{data.venues.map(item)}</View>}

      {!form && <Btn icon="add-circle-outline" label={v.suggest} testID="venue-suggest" onPress={() => { setForm(true); setMsg(null); }} />}
      {form && (
        <Card>
          <Txt weight="700">{v.suggest}</Txt>
          <Field label={v.suggestName} value={name} onChangeText={setName} maxLength={60} />
          <Field label={`${v.suggestCity} ${x.game.optional}`} value={sCity} onChangeText={setSCity} maxLength={40} />
          <Field label={`${v.suggestNote} ${x.game.optional}`} value={note} onChangeText={setNote} maxLength={200} multiline />
          <Row>
            <Btn kind="primary" small label={v.suggestSend} disabled={name.trim().length < 2} busy={busy} onPress={() => void suggest()} />
            <Btn small label={t.cancel} disabled={busy} onPress={() => setForm(false)} />
          </Row>
        </Card>
      )}
      {!!msg && <Notice tone={msg.ok ? 'good' : 'warn'}>{msg.text}</Notice>}
      {!!data?.suggested.length && (
        <Card style={{ gap: 4 }}>
          <Txt weight="700">{v.suggestedMine}</Txt>
          {data.suggested.map((s) => <Small key={s.id}>{s.city ? `${s.name}, ${s.city}` : s.name}</Small>)}
        </Card>
      )}
    </Screen>
  );
}
