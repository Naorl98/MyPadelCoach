// The member's own listings, grouped: drafts, published, sold.
import { useCallback, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { Listing } from '../../../../../web/src/client/api';
import { api, errorText, fill, useApp } from '../../../lib/app';
import { Btn, Empty, H2, Loading, Notice, Screen, useDir } from '../../../ui/kit';
import { ListingCard } from '../../../ui/market';

export default function Mine() {
  const { t, x } = useApp();
  const m = x.market;
  const { row } = useDir();
  const { width } = useWindowDimensions();
  const [items, setItems] = useState<Listing[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true); setErr(null);
    try { setItems((await api.marketMine()).listings); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  }, [t]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const col = (Math.min(width, 720) - 16 * 2 - 12) / 2;
  const note = (l: Listing) => l.status !== 'draft' ? undefined : l.missingPhotos.length === 1 ? m.draftPhotosMissing1 : l.missingPhotos.length ? fill(m.draftPhotosMissingN, { n: l.missingPhotos.length }) : l.missingFields.length ? m.draftFieldsMissing : m.draftReady;
  const group = (title: string, status: Listing['status']) => {
    const list = (items ?? []).filter((l) => l.status === status);
    if (!list.length) return null;
    return (
      <View key={status} style={{ gap: 10 }}>
        <H2>{title}</H2>
        <View style={{ flexDirection: row, flexWrap: 'wrap', gap: 12 }}>{list.map((l) => <ListingCard key={l.id} l={l} width={col} note={note(l)} />)}</View>
      </View>
    );
  };
  return (
    <Screen tabs title={m.mineTitle} refreshing={busy && items !== null} onRefresh={() => void load()}>
      <Btn kind="primary" icon="add" label={m.publishRacket} onPress={() => router.push('/market/edit/new')} />
      {!!err && <Notice tone="error">{err}</Notice>}
      {items === null && !err ? <Loading label={t.loading} /> : items && items.length === 0 ? <Empty>{m.mineEmpty}</Empty> : [group(m.drafts, 'draft'), group(m.published, 'published'), group(m.soldGroup, 'sold')]}
    </Screen>
  );
}
