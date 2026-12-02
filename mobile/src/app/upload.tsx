// The sheet behind the middle button: publish a clip to the feed, send a video for private analysis, or list a racket.
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useApp } from '../lib/app';
import { C, H2, IconBtn, Row, Small, Txt, useDir } from '../ui/kit';

export default function UploadSheet() {
  const { x } = useApp();
  const { row } = useDir();
  const insets = useSafeAreaInsets();
  const sh = x.shell;
  const go = (href: string) => { router.back(); setTimeout(() => router.push(href as never), 0); };
  const items: { icon: keyof typeof Ionicons.glyphMap; title: string; hint: string; href: string }[] = [
    { icon: 'play-circle-outline', title: sh.upPost, hint: sh.upPostHint, href: '/feed/compose' },
    { icon: 'analytics-outline', title: sh.upPrivate, hint: sh.upPrivateHint, href: '/coach/new' },
    { icon: 'pricetag-outline', title: sh.upRacket, hint: sh.upRacketHint, href: '/market/edit/new' },
  ];
  return (
    <View style={{ flex: 1, justifyContent: 'flex-end' }}>
      <Pressable accessibilityLabel={sh.close} style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.6)' }]} onPress={() => router.back()} />
      <View accessibilityViewIsModal style={{ backgroundColor: C.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, paddingBottom: insets.bottom + 16, gap: 10, borderTopWidth: 1, borderColor: C.line }}>
        <Row><H2 style={{ flex: 1 }}>{sh.uploadTitle}</H2><IconBtn name="close" label={sh.close} onPress={() => router.back()} /></Row>
        {items.map((it) => (
          <Pressable key={it.href} accessibilityRole="button" onPress={() => go(it.href)} style={({ pressed }) => [{ flexDirection: row, alignItems: 'center', gap: 12, padding: 14, borderRadius: 14, backgroundColor: C.raised, borderWidth: 1, borderColor: C.line }, pressed && { opacity: 0.7 }]}>
            <Ionicons name={it.icon} size={28} color={C.lime} />
            <View style={{ flex: 1, gap: 2 }}><Txt weight="700">{it.title}</Txt><Small>{it.hint}</Small></View>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
