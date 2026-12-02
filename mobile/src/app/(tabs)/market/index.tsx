// Second-hand rackets: everything published by other members and by you, newest first.
import { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { Listing, Shape } from '../../../../../web/src/client/api';
import { SHAPES } from '../../../../../web/src/shared/rackets';
import { api, errorText, useApp } from '../../../lib/app';
import { Btn, C, Chip, Empty, Field, H1, Loading, Notice, Row, Screen, Small, useDir } from '../../../ui/kit';
import { TopBar } from '../../../ui/TopBar';
import { ListingCard } from '../../../ui/market';

export default function Market() {
  const { t, x } = useApp();
  const m = x.market;
  const { row } = useDir();
  const { width } = useWindowDimensions();
  const [q, setQ] = useState('');
  const [shape, setShape] = useState<Shape | ''>('');
  const [items, setItems] = useState<Listing[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const load = useCallback(async (cursor: string | null) => {
    const mine = ++seq.current;
    setBusy(true); setErr(null);
    try {
      const r = await api.market(cursor, q.trim(), shape);
      if (mine !== seq.current) return;
      setItems((old) => (cursor && old ? [...old, ...r.listings] : r.listings));
      setNext(r.next);
    } catch (e) { if (mine === seq.current) setErr(errorText(e, t)); }
    finally { if (mine === seq.current) setBusy(false); }
  }, [q, shape, t]);

  // typing waits a moment before asking the server
  useEffect(() => { const id = setTimeout(() => void load(null), q ? 350 : 0); return () => clearTimeout(id); }, [q, shape]);
  // coming back from a listing or the editor shows what changed
  const first = useRef(true);
  useFocusEffect(useCallback(() => { if (first.current) { first.current = false; return; } void load(null); }, [load]));

  const col = (Math.min(width, 720) - 16 * 2 - 12) / 2;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar />
      <Screen tabs refreshing={busy && items !== null} onRefresh={() => void load(null)}>
        <H1>{m.title}</H1>
        <Row>
          <Btn kind="primary" icon="add" label={m.publishRacket} style={{ flex: 1 }} onPress={() => router.push('/market/edit/new')} />
          <Btn label={m.mine} onPress={() => router.push('/market/mine')} />
        </Row>
        <Field label={m.search} value={q} onChangeText={setQ} returnKeyType="search" autoCorrect={false} />
        <Row wrap accessibilityLabel={m.shapeFilter}>
          <Chip label={m.allShapes} on={shape === ''} onPress={() => setShape('')} />
          {SHAPES.filter((s) => s !== 'unknown').map((s) => <Chip key={s} label={m.shapes[s]} on={shape === s} onPress={() => setShape(s)} />)}
        </Row>
        {!!err && <Notice tone="error">{err}</Notice>}
        {items === null && !err ? <Loading label={t.loading} /> : items && items.length === 0 ? <Empty>{q.trim() || shape ? m.emptyFiltered : m.empty}</Empty> : (
          <View style={{ flexDirection: row, flexWrap: 'wrap', gap: 12 }}>
            {items?.map((l) => <ListingCard key={l.id} l={l} width={col} />)}
          </View>
        )}
        {!!next && <Btn label={m.more} busy={busy} onPress={() => void load(next)} />}
        <Small>{m.disclaimer}</Small>
      </Screen>
    </View>
  );
}
