// Top bar of the four tab roots: the VolleyAlley mark on the left, the member's avatar always at the top right.
import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fill, useApp } from '../lib/app';
import { Avatar, C } from './kit';
import { Wordmark } from './brand';

export function TopBar({ actions }: { actions?: ReactNode }) {
  const insets = useSafeAreaInsets();
  const { who, x } = useApp();
  if (who.state !== 'verified') return null;
  const n = who.social.requests;
  const name = who.displayName ?? who.username ?? '';
  return (
    <View style={[st.bar, { paddingTop: insets.top + 6 }]}>
      <Wordmark size={20} />
      <View style={{ flex: 1 }} />
      {actions}
      <Pressable accessibilityRole="button" accessibilityLabel={n ? fill(x.shell.menuRequests, { name, n }) : fill(x.shell.menu, { name })} onPress={() => router.push('/me')} hitSlop={8} testID="avatar">
        <Avatar url={who.avatarUrl} name={name} size={38} />
        {n > 0 && <View style={st.dot} />}
      </Pressable>
    </View>
  );
}

const st = StyleSheet.create({
  // direction is fixed on purpose: the avatar stays at the top right in Hebrew and in English
  bar: { flexDirection: 'row', direction: 'ltr', alignItems: 'center', gap: 6, paddingHorizontal: 14, paddingBottom: 8, backgroundColor: C.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  dot: { position: 'absolute', top: -1, right: -1, width: 12, height: 12, borderRadius: 6, backgroundColor: C.lime, borderWidth: 2, borderColor: C.bg },
});
