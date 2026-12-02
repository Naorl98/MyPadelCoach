// The shell of the signed-in app: every screen lives above one bottom bar that never moves. In Hebrew the tabs
// read from the right: פיד, המאמן שלי, העלאה, יד שנייה, צ׳אט. The middle button opens the upload sheet.
import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { api, fill, useApp } from '../../lib/app';
import { C, TAB_H, useDir } from '../../ui/kit';

type Icon = keyof typeof Ionicons.glyphMap;
const ITEMS: { name: 'feed' | 'coach' | 'upload' | 'market' | 'chat'; icon: Icon; iconOn: Icon }[] = [
  { name: 'feed', icon: 'play-circle-outline', iconOn: 'play-circle' },
  { name: 'coach', icon: 'analytics-outline', iconOn: 'analytics' },
  { name: 'upload', icon: 'add', iconOn: 'add' },
  { name: 'market', icon: 'pricetag-outline', iconOn: 'pricetag' },
  { name: 'chat', icon: 'chatbubble-ellipses-outline', iconOn: 'chatbubble-ellipses' },
];

function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const a = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setOpen(true));
    const b = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setOpen(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  return open;
}

function Bar({ state, navigateToTab }: BottomTabBarProps) {
  const { x } = useApp();
  const { row } = useDir();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardOpen();
  const [unread, setUnread] = useState(0);
  const current = state.routes[state.index]?.name;

  useEffect(() => {
    let live = true;
    const load = () => api.unread().then((u) => { if (live) setUnread(u.unread + u.requests); }, () => undefined);
    void load();
    const id = setInterval(load, 30000);
    return () => { live = false; clearInterval(id); };
  }, [current]);

  // with the keyboard open the bar steps aside, so the field being typed in stays right above the keys
  if (keyboard) return null;
  return (
    <View accessibilityRole="tablist" accessibilityLabel={x.navLabel} style={[st.bar, { flexDirection: row, height: TAB_H + insets.bottom, paddingBottom: insets.bottom }]}>
      {ITEMS.map((it) => {
        const on = current === it.name;
        const label = x.tabs[it.name];
        if (it.name === 'upload') {
          return (
            <Pressable key={it.name} accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push('/upload')} style={st.item}>
              <View style={st.plus}><Ionicons name="add" size={28} color={C.onLime} /></View>
            </Pressable>
          );
        }
        const route = state.routes.find((r) => r.name === it.name);
        // a second tap on the current tab goes back to its first screen
        const press = () => { if (on) router.dismissTo(`/${it.name}`); else if (route) navigateToTab(route.key); };
        const badge = it.name === 'chat' ? unread : 0;
        return (
          <Pressable key={it.name} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={badge ? `${label}, ${fill(x.unread, { n: badge })}` : label} onPress={press} style={st.item}>
            <View>
              <Ionicons name={on ? it.iconOn : it.icon} size={24} color={on ? C.lime : C.muted} />
              {!!badge && <View style={st.badge}><Text style={st.badgeTxt}>{badge > 99 ? '99+' : badge}</Text></View>}
            </View>
            <Text numberOfLines={1} style={{ color: on ? C.lime : C.muted, fontSize: 11.5, fontWeight: on ? '700' : '500' }}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs tabBar={(p) => <Bar {...p} />} screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: C.bg } }}>
      <Tabs.Screen name="feed" />
      <Tabs.Screen name="coach" />
      <Tabs.Screen name="market" />
      <Tabs.Screen name="chat" />
      <Tabs.Screen name="me" options={{ href: null }} />
      <Tabs.Screen name="index" options={{ href: null }} />
    </Tabs>
  );
}

const st = StyleSheet.create({
  bar: { backgroundColor: C.sunken, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line, alignItems: 'stretch' },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 2, minHeight: 48 },
  plus: { width: 46, height: 46, borderRadius: 23, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center' },
  badge: { position: 'absolute', top: -5, right: -10, minWidth: 17, height: 17, borderRadius: 9, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeTxt: { color: C.onLime, fontSize: 10.5, fontWeight: '800' },
});
