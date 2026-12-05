// The five photos of a listing: a strip that swipes one photo at a time, and a full-screen view where a pinch
// or a double tap enlarges the original. The 360° view opens the same full-screen view at the matching photo.
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import { Modal, Pressable, ScrollView, View, useWindowDimensions, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Listing } from '../../../web/src/client/api';
import { ANGLES, type Angle } from '../../../web/src/shared/rackets';
import { fill, media, useApp } from '../lib/app';
import { C, IconBtn, R, Row, Small, Txt } from './kit';

export function PhotoStrip({ listing, width, name, onOpen }: { listing: Listing; width: number; name: string; onOpen: (a: Angle) => void }) {
  const { x, rtl } = useApp();
  const m = x.market;
  const [i, setI] = useState(0);
  const ref = useRef<ComponentRef<typeof ScrollView>>(null);
  const order = rtl ? [...ANGLES].reverse() : [...ANGLES]; // the first photo sits where reading starts
  const shown = rtl ? ANGLES.length - 1 - i : i;
  useEffect(() => { if (rtl) ref.current?.scrollTo({ x: width * (ANGLES.length - 1), animated: false }); }, [rtl, width]);
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setI(Math.max(0, Math.min(ANGLES.length - 1, Math.round(e.nativeEvent.contentOffset.x / width))));
  return (
    <View style={{ gap: 6 }}>
      <ScrollView ref={ref} horizontal pagingEnabled showsHorizontalScrollIndicator={false} onScroll={onScroll} scrollEventThrottle={32} accessibilityLabel={m.gallery}
        contentOffset={rtl ? { x: width * (ANGLES.length - 1), y: 0 } : undefined} style={{ width, borderRadius: R, backgroundColor: C.black }}>
        {order.map((a) => {
          const src = media(listing.photos[a]);
          return (
            <Pressable key={a} disabled={!src} accessibilityRole="imagebutton" accessibilityLabel={fill(m.openZoom, { angle: m.angles[a] })} onPress={() => onOpen(a)} style={{ width, height: width, alignItems: 'center', justifyContent: 'center' }}>
              {src ? <Image source={src} style={{ width, height: width }} contentFit="contain" transition={120} accessibilityLabel={fill(m.photoAlt, { angle: m.angles[a], name })} /> : <Small tone="onMedia">{`${m.angles[a]}: ${m.photoMissing}`}</Small>}
              <View style={{ position: 'absolute', bottom: 10, left: 10, backgroundColor: C.scrim, borderRadius: 99, paddingHorizontal: 10, paddingVertical: 2 }}><Txt size={13} weight="600" tone="onMedia">{m.angles[a]}</Txt></View>
            </Pressable>
          );
        })}
      </ScrollView>
      <Row style={{ justifyContent: 'center' }} gap={6}>
        {ANGLES.map((a, k) => <View key={a} style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: k === shown ? C.accent : C.line }} />)}
        <Small ltr num style={{ marginLeft: 6 }}>{fill(m.counter, { i: shown + 1, n: ANGLES.length })}</Small>
      </Row>
    </View>
  );
}

export function ZoomModal({ listing, name, at, onClose }: { listing: Listing; name: string; at: Angle | null; onClose: () => void }) {
  const { x } = useApp();
  const m = x.market;
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const have = ANGLES.filter((a) => listing.photos[a]);
  const [cur, setCur] = useState<Angle | null>(at);
  const pager = useRef<ComponentRef<typeof ScrollView>>(null);
  useEffect(() => {
    setCur(at);
    if (at) setTimeout(() => pager.current?.scrollTo({ x: width * Math.max(0, have.indexOf(at)), animated: false }), 0);
  }, [at]);
  const h = height - insets.top - insets.bottom - 110;
  return (
    <Modal visible={at !== null} animationType="fade" onRequestClose={onClose} statusBarTranslucent presentationStyle="fullScreen">
      <View accessibilityViewIsModal style={{ flex: 1, backgroundColor: C.black, paddingTop: insets.top, paddingBottom: insets.bottom }}>
        <StatusBar style="light" />
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, minHeight: 52 }}>
          <IconBtn name="close" label={x.shell.close} color={C.onMedia} onPress={onClose} />
          <Txt center weight="700" tone="onMedia" style={{ flex: 1 }} numberOfLines={1} testID="zoom-angle">{cur ? `${m.angles[cur]} · ${name}` : name}</Txt>
          <View style={{ width: 44 }} />
        </View>
        <ScrollView ref={pager} horizontal pagingEnabled showsHorizontalScrollIndicator={false} scrollEventThrottle={32} accessibilityLabel={fill(m.zoomTitle, { name })}
          onScroll={(e) => setCur(have[Math.max(0, Math.min(have.length - 1, Math.round(e.nativeEvent.contentOffset.x / width)))] ?? null)}>
          {have.map((a) => (
            // each photo zooms inside its own scroll view: pinch, or double tap, then drag
            <ScrollView key={a} style={{ width, height: h }} contentContainerStyle={{ width, height: h, alignItems: 'center', justifyContent: 'center' }} maximumZoomScale={5} minimumZoomScale={1} bouncesZoom centerContent showsHorizontalScrollIndicator={false} showsVerticalScrollIndicator={false}>
              <Image source={media(listing.photos[a])} style={{ width, height: h }} contentFit="contain" accessibilityLabel={fill(m.photoAlt, { angle: m.angles[a], name })} testID={`zoom-${a}`} />
            </ScrollView>
          ))}
        </ScrollView>
        <Small center tone="onMedia" style={{ padding: 10, opacity: 0.75 }}>{m.zoomHint}</Small>
      </View>
    </Modal>
  );
}
