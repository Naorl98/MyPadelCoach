// The small set of building blocks every screen uses. Direction is handled here, not by the system: the app
// follows the language chosen inside it (Hebrew right-to-left by default, English on request) and switches
// at once, without a restart.
import type { ReactNode } from 'react';
import {
  ActivityIndicator, I18nManager, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewProps, type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { media, useApp } from '../lib/app';

export const C = {
  bg: '#07130E', card: '#0F2018', raised: '#17291F', sunken: '#0A1A13', line: '#25392D',
  ink: '#F1F6EC', muted: '#9DB0A3', lime: '#B8F53B', onLime: '#07130E', limeSoft: '#1F3312',
  danger: '#FF7A6B', dangerSoft: '#3A1814', warn: '#FFC857', warnSoft: '#33290F', good: '#6EE7A0', black: '#000000',
};
export const R = 14;
/** Height of the bottom bar without the safe-area inset. */
export const TAB_H = 58;

export const useDir = () => {
  const { rtl } = useApp();
  const flip = rtl !== !!I18nManager.isRTL; // react-native-web has no isRTL field
  return { rtl, row: (flip ? 'row-reverse' : 'row') as 'row' | 'row-reverse', align: (rtl ? 'right' : 'left') as 'right' | 'left', start: (flip ? 'flex-end' : 'flex-start') as 'flex-end' | 'flex-start', end: (flip ? 'flex-start' : 'flex-end') as 'flex-end' | 'flex-start' };
};

type Tone = 'ink' | 'muted' | 'lime' | 'danger' | 'warn' | 'onLime';
export interface TxtProps extends TextProps { size?: number; weight?: TextStyle['fontWeight']; tone?: Tone; center?: boolean; ltr?: boolean }
export function Txt({ size = 16, weight = '400', tone = 'ink', center, ltr, style, ...p }: TxtProps) {
  const { rtl, align } = useDir();
  return <Text {...p} style={[{ color: C[tone], fontSize: size, lineHeight: Math.round(size * 1.42), fontWeight: weight, textAlign: center ? 'center' : ltr ? 'left' : align, writingDirection: ltr ? 'ltr' : rtl ? 'rtl' : 'ltr' }, style]} />;
}
export const H1 = (p: TxtProps) => <Txt size={24} weight="800" accessibilityRole="header" {...p} />;
export const H2 = (p: TxtProps) => <Txt size={18} weight="700" accessibilityRole="header" {...p} />;
export const Small = (p: TxtProps) => <Txt size={13.5} tone="muted" {...p} />;

export function Row({ style, gap = 8, wrap, ...p }: ViewProps & { gap?: number; wrap?: boolean }) {
  const { row } = useDir();
  return <View {...p} style={[{ flexDirection: row, alignItems: 'center', gap, flexWrap: wrap ? 'wrap' : 'nowrap' }, style]} />;
}
export const Col = ({ style, gap = 10, ...p }: ViewProps & { gap?: number }) => <View {...p} style={[{ gap }, style]} />;
export const Card = ({ style, ...p }: ViewProps) => <View {...p} style={[s.card, style]} />;
export const Spacer = () => <View style={{ flex: 1 }} />;

export interface BtnProps extends Omit<PressableProps, 'style' | 'children'> { label: string; kind?: 'primary' | 'plain' | 'danger' | 'ghost'; small?: boolean; busy?: boolean; icon?: keyof typeof Ionicons.glyphMap; style?: StyleProp<ViewStyle> }
export function Btn({ label, kind = 'plain', small, busy, icon, disabled, style, ...p }: BtnProps) {
  const { row } = useDir();
  const fg = kind === 'primary' ? C.onLime : kind === 'danger' ? C.danger : C.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }} disabled={disabled || busy} {...p}
      style={({ pressed }) => [s.btn, { flexDirection: row }, small && s.btnSmall, kind === 'primary' && { backgroundColor: C.lime, borderColor: C.lime }, kind === 'ghost' && { backgroundColor: 'transparent', borderColor: 'transparent' }, kind === 'danger' && { borderColor: C.dangerSoft, backgroundColor: C.dangerSoft }, (disabled || busy) && { opacity: 0.45 }, pressed && { opacity: 0.7 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={small ? 16 : 19} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: '700', fontSize: small ? 14 : 16, textAlign: 'center' }}>{label}</Text>
    </Pressable>
  );
}

export function IconBtn({ name, label, onPress, color = C.ink, size = 24, badge }: { name: keyof typeof Ionicons.glyphMap; label: string; onPress?: () => void; color?: string; size?: number; badge?: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.6 }]}>
      <Ionicons name={name} size={size} color={color} />
      {!!badge && <View style={s.badge}><Text style={s.badgeTxt}>{badge > 99 ? '99+' : badge}</Text></View>}
    </Pressable>
  );
}

export function Chip({ label, on, onPress, disabled }: { label: string; on?: boolean; onPress?: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on, disabled: !!disabled }} disabled={disabled} onPress={onPress} style={[s.chip, on && { backgroundColor: C.lime, borderColor: C.lime }, disabled && { opacity: 0.45 }]}>
      <Text style={{ color: on ? C.onLime : C.ink, fontWeight: '600', fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}

export interface FieldProps extends TextInputProps { label: string; hint?: string; error?: string | null; ltr?: boolean }
export function Field({ label, hint, error, ltr, style, ...p }: FieldProps) {
  const { rtl, align } = useDir();
  return (
    <View style={{ gap: 6 }}>
      <Txt weight="600" size={15}>{label}</Txt>
      <TextInput accessibilityLabel={label} placeholderTextColor={C.muted} selectionColor={C.lime} {...p}
        style={[s.input, { textAlign: ltr ? 'left' : align, writingDirection: ltr ? 'ltr' : rtl ? 'rtl' : 'ltr' }, p.multiline && { minHeight: 110, textAlignVertical: 'top', paddingTop: 12 }, !!error && { borderColor: C.danger }, style]} />
      {!!hint && !error && <Small>{hint}</Small>}
      {!!error && <Txt size={13.5} tone="danger" accessibilityLiveRegion="polite">{error}</Txt>}
    </View>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'error' | 'good' }) {
  const bg = tone === 'error' ? C.dangerSoft : tone === 'warn' ? C.warnSoft : tone === 'good' ? C.limeSoft : C.raised;
  const fg: Tone = tone === 'error' ? 'danger' : tone === 'warn' ? 'warn' : 'ink';
  return <View accessibilityLiveRegion="polite" style={{ backgroundColor: bg, borderRadius: R, padding: 12 }}><Txt size={14.5} tone={fg}>{children}</Txt></View>;
}
export const Loading = ({ label }: { label?: string }) => <View style={{ padding: 28, alignItems: 'center', gap: 10 }}><ActivityIndicator color={C.lime} />{!!label && <Small center>{label}</Small>}</View>;
export const Empty = ({ children }: { children: ReactNode }) => <View style={{ padding: 28 }}><Txt tone="muted" center>{children}</Txt></View>;

export function Avatar({ url, name, size = 36 }: { url: string | null | undefined; name: string | null | undefined; size?: number }) {
  const src = media(url);
  const letter = (name ?? '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.raised, borderWidth: 1, borderColor: C.line, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {src ? <Image source={src} style={{ width: size, height: size }} contentFit="cover" accessibilityIgnoresInvertColors /> : <Text style={{ color: C.lime, fontWeight: '800', fontSize: size * 0.42 }}>{letter}</Text>}
    </View>
  );
}

/** Top bar of a pushed screen: back on the leading side, the title, optional actions on the trailing side. */
export function Header({ title, right, onBack }: { title: string; right?: ReactNode; onBack?: () => void }) {
  const { rtl, row } = useDir();
  const insets = useSafeAreaInsets();
  const { t } = useApp();
  return (
    <View style={[s.header, { paddingTop: insets.top + 6, flexDirection: row }]}>
      <IconBtn name={rtl ? 'chevron-forward' : 'chevron-back'} label={t.back} onPress={onBack ?? (() => (router.canGoBack() ? router.back() : router.replace('/')))} />
      <Txt weight="700" size={17} numberOfLines={1} style={{ flex: 1 }}>{title}</Txt>
      {right}
    </View>
  );
}

export interface ScreenProps { children: ReactNode; title?: string; right?: ReactNode; scroll?: boolean; tabs?: boolean; refreshing?: boolean; onRefresh?: () => void; footer?: ReactNode; pad?: boolean; onBack?: () => void }
/** A screen body. `tabs`: the screen sits above the bottom bar and leaves room for it; otherwise it clears the home indicator itself. */
export function Screen({ children, title, right, scroll = true, tabs, refreshing, onRefresh, footer, pad = true, onBack }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const bottom = tabs ? 16 : insets.bottom + 16;
  const body = scroll ? (
    <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{ padding: pad ? 16 : 0, paddingBottom: bottom + (footer ? 8 : 0), gap: 14 }}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.lime} colors={[C.lime]} progressBackgroundColor={C.card} /> : undefined}>
      {children}
    </ScrollView>
  ) : <View style={{ flex: 1 }}>{children}</View>;
  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: C.bg }} behavior={Platform.OS === 'web' ? undefined : 'padding'}>
      {title !== undefined && <Header title={title} right={right} onBack={onBack} />}
      {body}
      {footer && <View style={[s.footer, { paddingBottom: tabs ? 10 : insets.bottom + 10 }]}>{footer}</View>}
    </KeyboardAvoidingView>
  );
}

export const s = StyleSheet.create({
  card: { backgroundColor: C.card, borderRadius: R, borderWidth: 1, borderColor: C.line, padding: 14, gap: 10 },
  btn: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.raised, alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnSmall: { minHeight: 38, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  chip: { minHeight: 42, paddingHorizontal: 15, borderRadius: 99, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.sunken, color: C.ink, paddingHorizontal: 14, fontSize: 16 },
  header: { alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingBottom: 6, backgroundColor: C.bg, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: C.line },
  footer: { paddingHorizontal: 16, paddingTop: 10, gap: 8, backgroundColor: C.bg, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: C.line },
  badge: { position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeTxt: { color: C.onLime, fontSize: 11, fontWeight: '800' },
});
