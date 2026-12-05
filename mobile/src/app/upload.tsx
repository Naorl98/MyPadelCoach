// The sheet behind the plus: publish a clip to the feed, list a racket, or (while video analysis is switched on)
// send a video for private analysis.
import { useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { config } from '@/core/config';
import { useApp } from '../lib/app';
import { C, H2, IconBtn, Row, Small, Txt, useDir, useReducedMotion } from '../ui/kit';
import { Icon, type TabIcon } from '../ui/icons';

export default function UploadSheet() {
  const { x } = useApp();
  const { row, rtl } = useDir();
  const insets = useSafeAreaInsets();
  const reduced = useReducedMotion();
  // the sheet rises a short way while the screen behind dims; with reduced motion it is simply there
  const rise = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (reduced) { rise.setValue(1); return; }
    Animated.timing(rise, { toValue: 1, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [reduced, rise]);
  const sh = x.shell;
  const go = (href: string) => { router.back(); setTimeout(() => router.push(href as never), 0); };
  const items: { icon: TabIcon; title: string; hint: string; href: string }[] = [
    { icon: 'feed', title: sh.upPost, hint: sh.upPostHint, href: '/feed/compose' },
    // a private video for analysis, only while video analysis is switched on
    ...(config.features.coach ? [{ icon: 'lock' as const, title: sh.upPrivate, hint: sh.upPrivateHint, href: '/coach/new' }] : []),
    { icon: 'market', title: sh.upRacket, hint: sh.upRacketHint, href: '/market/edit/new' },
  ];
  return (
    <View style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Pressable accessibilityLabel={sh.close} style={[StyleSheet.absoluteFill, { backgroundColor: C.backdrop }]} onPress={() => router.back()} />
      <Animated.View accessibilityViewIsModal testID="upload-sheet"
        style={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 16, paddingTop: 10, paddingBottom: insets.bottom + 12, opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }] }}>
        <View style={{ alignSelf: 'center', width: 36, height: 4, borderRadius: 2, backgroundColor: C.line, marginBottom: 6 }} />
        <Row><H2 style={{ flex: 1 }}>{sh.uploadTitle}</H2><IconBtn name="close" label={sh.close} onPress={() => router.back()} /></Row>
        {items.map((it, i) => (
          <Pressable key={it.href} accessibilityRole="button" onPress={() => go(it.href)}
            style={({ pressed }) => [{ flexDirection: row, alignItems: 'center', gap: 14, paddingVertical: 14, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }, pressed && { opacity: 0.6 }]}>
            <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: C.accentSoft, alignItems: 'center', justifyContent: 'center' }}><Icon name={it.icon} color={C.accent} under={C.accentSoft} /></View>
            <View style={{ flex: 1, gap: 2 }}><Txt weight="700">{it.title}</Txt><Small>{it.hint}</Small></View>
            <Ionicons name={rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={C.muted} />
          </Pressable>
        ))}
      </Animated.View>
    </View>
  );
}
