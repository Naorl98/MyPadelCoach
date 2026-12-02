// Shared pieces of the marketplace screens.
import { Alert, Platform, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { Listing } from '../../../web/src/client/api';
import { fill, media, useApp } from '../lib/app';
import { C, R, Row, Small, Txt } from './kit';

export const listingName = (l: Pick<Listing, 'brand' | 'model'>, untitled: string) => `${l.brand} ${l.model}`.trim() || untitled;
export const price = (n: number | null, none: string) => (n === null ? none : `₪${n.toLocaleString('en-US')}`);

/** Ask before something that cannot be undone. Resolves true when the member agrees. */
export function confirm(title: string, body: string, yes: string, no: string, danger = false): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(globalThis.confirm(`${title}\n\n${body}`));
  return new Promise((ok) => Alert.alert(title, body, [{ text: no, style: 'cancel', onPress: () => ok(false) }, { text: yes, style: danger ? 'destructive' : 'default', onPress: () => ok(true) }], { cancelable: true, onDismiss: () => ok(false) }));
}

export function StatusTag({ status }: { status: Listing['status'] }) {
  const { x } = useApp();
  const m = x.market;
  const label = status === 'sold' ? m.sold : status === 'draft' ? m.draft : m.available;
  const bg = status === 'sold' ? C.dangerSoft : status === 'draft' ? C.warnSoft : C.limeSoft;
  const fg = status === 'sold' ? 'danger' : status === 'draft' ? 'warn' : 'lime';
  return <View style={{ backgroundColor: bg, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 3, alignSelf: 'flex-start' }}><Txt size={12.5} weight="700" tone={fg}>{label}</Txt></View>;
}

export function ListingCard({ l, width, note }: { l: Listing; width: number; note?: string }) {
  const { x } = useApp();
  const m = x.market;
  const name = listingName(l, m.untitled);
  const src = media(l.photos.front);
  const facts = [l.shape ? m.shapes[l.shape] : null, l.condition ? m.conditions[l.condition] : null].filter(Boolean).join(' · ');
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${name}, ${price(l.priceIls, m.noPrice)}`} onPress={() => router.push(`/market/${l.id}`)}
      style={({ pressed }) => [{ width, backgroundColor: C.card, borderRadius: R, borderWidth: 1, borderColor: C.line, overflow: 'hidden' }, pressed && { opacity: 0.75 }]}>
      <View style={{ width: '100%', aspectRatio: 1, backgroundColor: C.sunken, alignItems: 'center', justifyContent: 'center' }}>
        {src ? <Image source={src} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} /> : <Small>{m.noPhoto}</Small>}
        {l.status !== 'published' && <View style={{ position: 'absolute', top: 8, left: 8 }}><StatusTag status={l.status} /></View>}
      </View>
      <View style={{ padding: 10, gap: 2 }}>
        <Txt weight="700" numberOfLines={1}>{name}</Txt>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt weight="800" tone="lime" ltr>{price(l.priceIls, m.noPrice)}</Txt>
        </Row>
        {!!facts && <Small numberOfLines={1}>{facts}</Small>}
        {!!note && <Small numberOfLines={1} tone="warn">{note}</Small>}
      </View>
    </Pressable>
  );
}

export function matchesText(l: Pick<Listing, 'matchesKind' | 'matchesN'>, m: ReturnType<typeof useApp>['x']['market']): string {
  if (l.matchesKind === 'unknown') return m.matchesUnknown;
  if (l.matchesKind === 'approx' && l.matchesN !== null) return fill(m.matchesApprox, { n: l.matchesN });
  if (l.matchesKind === 'exact' && l.matchesN !== null) return l.matchesN === 1 ? m.matchesExact1 : fill(m.matchesExact, { n: l.matchesN });
  return m.notStated;
}
