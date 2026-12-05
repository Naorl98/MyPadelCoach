// The shell of the signed-in app: every screen lives above one bottom bar that never moves. In Hebrew the tabs
// read from the right: יד שנייה, (המאמן שלי,) הוספה, פיד, צ׳אט. The plus opens the creation sheet. המאמן שלי shows only
// while video analysis is switched on (config.features.coach).
import { useEffect, useState } from 'react';
import { Keyboard, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Tabs, router } from 'expo-router';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { fill, useApp } from '../../lib/app';
import { barRow, visibleTabs } from '../../lib/tabs';
import { C, TAB_H } from '../../ui/kit';
import { Icon } from '../../ui/icons';
import { config } from '@/core/config';
import { chatApi } from '@/features/chat';

const TABS = visibleTabs(config.features);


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
  const { x, rtl } = useApp();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardOpen();
  const [unread, setUnread] = useState(0);
  const current = state.routes[state.index]?.name;

  useEffect(() => {
    let live = true;
    const load = () => chatApi.unread().then((u) => { if (live) setUnread(u.unread + u.requests); }, () => undefined);
    void load();
    const id = setInterval(load, 30000);
    return () => { live = false; clearInterval(id); };
  }, [current]);

  // with the keyboard open the bar steps aside, so the field being typed in stays right above the keys
  if (keyboard) return null;
  // The bar lays itself out left to right whatever the system or the page says (`direction: 'ltr'` in st.bar),
  // and the app's own language alone decides which end the order starts from. Nothing else may reverse it.
  return (
    <View accessibilityRole="tablist" accessibilityLabel={x.navLabel} style={[st.bar, { flexDirection: barRow(rtl), height: TAB_H + insets.bottom, paddingBottom: insets.bottom }]}>
      {TABS.map((name) => {
        const label = x.tabs[name];
        if (name === 'upload') {
          return (
            <Pressable key={name} accessibilityRole="button" accessibilityLabel={label} onPress={() => router.push('/upload')} style={st.item} testID="tab-upload">
              {({ pressed }) => (
                <>
                  <View style={st.slot}><View style={[st.plus, pressed && { backgroundColor: C.accentPressed }]}><Icon name="plus" size={24} color={C.onAccent} /></View></View>
                  <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={st.label}>{label}</Text>
                </>
              )}
            </Pressable>
          );
        }
        const on = current === name;
        const route = state.routes.find((r) => r.name === name);
        // a second tap on the current tab goes back to its first screen
        const press = () => { if (on) router.dismissTo(`/${name}`); else if (route) navigateToTab(route.key); };
        const badge = name === 'chat' ? unread : 0;
        return (
          <Pressable key={name} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={badge ? `${label}, ${fill(x.unread, { n: badge })}` : label} onPress={press} style={st.item} testID={`tab-${name}`}>
            {({ pressed }) => (
              <>
                <View style={st.slot}>
                  <View style={[st.pill, on && { backgroundColor: C.accentSoft }, pressed && !on && { backgroundColor: C.sunken }]}>
                    <Icon name={name} color={on ? C.accent : C.muted} under={on ? C.accentSoft : pressed ? C.sunken : C.card} strokeWidth={on ? 2 : 1.7} />
                    {!!badge && <View style={st.badge}><Text style={st.badgeTxt}>{badge > 99 ? '99+' : badge}</Text></View>}
                  </View>
                </View>
                <Text numberOfLines={1} maxFontSizeMultiplier={1.2} style={[st.label, on && st.labelOn]}>{label}</Text>
              </>
            )}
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
      <Tabs.Screen name="coach" options={config.features.coach ? undefined : { href: null }} />
      <Tabs.Screen name="market" />
      <Tabs.Screen name="chat" />
      <Tabs.Screen name="me" />
      <Tabs.Screen name="index" options={{ href: null }} />
    </Tabs>
  );
}

const st = StyleSheet.create({
  bar: { direction: 'ltr', backgroundColor: C.card, borderTopWidth: 1, borderTopColor: C.line, alignItems: 'stretch', paddingHorizontal: 4 },
  item: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 1, minHeight: 48 },
  /** every item keeps the same box for its icon, so the five labels share one baseline */
  slot: { height: 40, alignItems: 'center', justifyContent: 'center' },
  pill: { width: 52, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  plus: { width: 40, height: 40, borderRadius: 20, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center' },
  label: { color: C.muted, fontSize: 11.5, lineHeight: 16, fontWeight: '500', textAlign: 'center' },
  labelOn: { color: C.accent, fontWeight: '700' },
  badge: { position: 'absolute', top: -3, right: 4, minWidth: 17, height: 17, borderRadius: 9, backgroundColor: C.accent, borderWidth: 1.5, borderColor: C.card, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeTxt: { color: C.onAccent, fontSize: 10, fontWeight: '700', lineHeight: 13 },
});
