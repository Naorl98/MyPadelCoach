// The small set of building blocks every screen uses. Direction is handled here, not by the system: the app
// follows the language chosen inside it (Hebrew right-to-left by default, English on request) and switches
// at once, without a restart.
import { useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, I18nManager, KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View,
  type PressableProps, type StyleProp, type TextInputProps, type TextProps, type TextStyle, type ViewProps, type ViewStyle,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { media, useApp } from '../lib/app';

/**
 * The palette. Light and calm: warm paper, white surfaces for discrete objects, charcoal text and one accent (deep
 * green). Video and photos sit on black; `onMedia` and `scrim` are for the little that is drawn over them.
 */
export const C = {
  bg: '#F7F4EE', card: '#FFFFFF', sunken: '#EFEAE1', line: '#E3DCD0',
  ink: '#22252A', muted: '#696D73',
  accent: '#1E5B45', accentPressed: '#174836', accentSoft: '#E2EDE7', onAccent: '#FFFFFF',
  danger: '#B3392A', dangerSoft: '#F8E6E2', warn: '#8A5A00', warnSoft: '#F8EDD6',
  black: '#000000', onMedia: '#FFFFFF', scrim: 'rgba(0,0,0,0.55)', backdrop: 'rgba(34,37,42,0.45)',
};
export const R = 12;
/** Height of the bottom bar without the safe-area inset. */
export const TAB_H = 64;

export const useDir = () => {
  const { rtl } = useApp();
  const flip = rtl !== !!I18nManager.isRTL; // react-native-web has no isRTL field
  return { rtl, row: (flip ? 'row-reverse' : 'row') as 'row' | 'row-reverse', align: (rtl ? 'right' : 'left') as 'right' | 'left', start: (flip ? 'flex-end' : 'flex-start') as 'flex-end' | 'flex-start', end: (flip ? 'flex-start' : 'flex-end') as 'flex-end' | 'flex-start' };
};

const TABULAR: TextStyle['fontVariant'] = ['tabular-nums'];
type Tone = 'ink' | 'muted' | 'accent' | 'danger' | 'warn' | 'onAccent' | 'onMedia';
export interface TxtProps extends TextProps { size?: number; weight?: TextStyle['fontWeight']; tone?: Tone; center?: boolean; ltr?: boolean; /** times, prices, counts: digits of equal width */ num?: boolean }
export function Txt({ size = 16, weight = '400', tone = 'ink', center, ltr, num, style, ...p }: TxtProps) {
  const { rtl, align } = useDir();
  return <Text {...p} style={[{ color: C[tone], fontSize: size, lineHeight: Math.round(size * 1.5), fontWeight: weight, fontVariant: num ? TABULAR : undefined, textAlign: center ? 'center' : ltr ? 'left' : align, writingDirection: ltr ? 'ltr' : rtl ? 'rtl' : 'ltr' }, style]} />;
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
/** A part of a flat screen: no box, a hairline below it. For forms, lists and settings; a Card is for a discrete object. */
export const Section = ({ style, ...p }: ViewProps) => <View {...p} style={[s.section, style]} />;
export const Spacer = () => <View style={{ flex: 1 }} />;

export interface BtnProps extends Omit<PressableProps, 'style' | 'children'> { label: string; kind?: 'primary' | 'plain' | 'danger' | 'ghost'; small?: boolean; busy?: boolean; icon?: keyof typeof Ionicons.glyphMap; style?: StyleProp<ViewStyle> }
/** primary: the one main action of a screen. plain: everything else. ghost: a quiet text action. danger: destructive. */
export function Btn({ label, kind = 'plain', small, busy, icon, disabled, style, ...p }: BtnProps) {
  const { row } = useDir();
  const fg = kind === 'primary' ? C.onAccent : kind === 'danger' ? C.danger : kind === 'ghost' ? C.accent : C.ink;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled: !!disabled || !!busy, busy: !!busy }} disabled={disabled || busy} {...p}
      style={({ pressed }) => [s.btn, { flexDirection: row }, small && s.btnSmall,
        kind === 'primary' && { backgroundColor: pressed ? C.accentPressed : C.accent, borderColor: pressed ? C.accentPressed : C.accent },
        kind === 'ghost' && { backgroundColor: pressed ? C.accentSoft : 'transparent', borderColor: 'transparent' },
        kind === 'danger' && { borderColor: C.dangerSoft, backgroundColor: C.dangerSoft },
        kind === 'plain' && pressed && { backgroundColor: C.sunken },
        kind === 'danger' && pressed && { opacity: 0.75 },
        (disabled || busy) && { opacity: 0.45 }, style]}>
      {busy ? <ActivityIndicator color={fg} /> : icon ? <Ionicons name={icon} size={small ? 16 : 19} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: '700', fontSize: small ? 14 : 16, lineHeight: small ? 20 : 23, textAlign: 'center', flexShrink: 1 }}>{label}</Text>
    </Pressable>
  );
}

export function IconBtn({ name, label, onPress, color = C.ink, size = 24, badge }: { name: keyof typeof Ionicons.glyphMap; label: string; onPress?: () => void; color?: string; size?: number; badge?: number }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} hitSlop={6} style={({ pressed }) => [s.iconBtn, pressed && { opacity: 0.55 }]}>
      <Ionicons name={name} size={size} color={color} />
      {!!badge && <View style={s.badge}><Text style={s.badgeTxt}>{badge > 99 ? '99+' : badge}</Text></View>}
    </Pressable>
  );
}

/** A choice in a filter or a form. Selected: the accent as a tint, a border and the text colour. */
export function Chip({ label, on, onPress, disabled }: { label: string; on?: boolean; onPress?: () => void; disabled?: boolean }) {
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: !!on, disabled: !!disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [s.chip, on && { backgroundColor: C.accentSoft, borderColor: C.accent }, pressed && !on && { backgroundColor: C.sunken }, disabled && { opacity: 0.45 }]}>
      <Text style={{ color: on ? C.accent : C.ink, fontWeight: on ? '700' : '500', fontSize: 15, lineHeight: 21 }}>{label}</Text>
    </Pressable>
  );
}

/** The count of something waiting (unread messages, requests). */
export function Count({ n, quiet }: { n: number; quiet?: boolean }) {
  if (!(n > 0)) return null;
  return <View style={[s.count, quiet && { backgroundColor: C.sunken }]}><Text style={[s.countTxt, quiet && { color: C.muted }]}>{n > 99 ? '99+' : n}</Text></View>;
}

export interface FieldProps extends TextInputProps { label: string; hint?: string; error?: string | null; ltr?: boolean }
export function Field({ label, hint, error, ltr, style, onFocus, onBlur, ...p }: FieldProps) {
  const { rtl, align } = useDir();
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt weight="600" size={15}>{label}</Txt>
      <TextInput accessibilityLabel={label} placeholderTextColor={C.muted} selectionColor={C.accent} {...p}
        onFocus={(e) => { setFocused(true); onFocus?.(e); }} onBlur={(e) => { setFocused(false); onBlur?.(e); }}
        style={[s.input, { textAlign: ltr ? 'left' : align, writingDirection: ltr ? 'ltr' : rtl ? 'rtl' : 'ltr' }, p.multiline && { minHeight: 110, textAlignVertical: 'top', paddingTop: 12 }, focused && { borderColor: C.accent }, !!error && { borderColor: C.danger }, style]} />
      {!!hint && !error && <Small>{hint}</Small>}
      {!!error && <Txt size={13.5} tone="danger" accessibilityLiveRegion="polite">{error}</Txt>}
    </View>
  );
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'warn' | 'error' | 'good' }) {
  const bg = tone === 'error' ? C.dangerSoft : tone === 'warn' ? C.warnSoft : tone === 'good' ? C.accentSoft : C.sunken;
  const fg: Tone = tone === 'error' ? 'danger' : tone === 'warn' ? 'warn' : tone === 'good' ? 'accent' : 'ink';
  return <View accessibilityLiveRegion="polite" style={{ backgroundColor: bg, borderRadius: R, paddingHorizontal: 14, paddingVertical: 11 }}><Txt size={14.5} tone={fg}>{children}</Txt></View>;
}
export const Loading = ({ label }: { label?: string }) => <View style={{ paddingVertical: 36, paddingHorizontal: 24, alignItems: 'center', gap: 10 }}><ActivityIndicator color={C.accent} />{!!label && <Small center>{label}</Small>}</View>;
export const Empty = ({ children }: { children: ReactNode }) => <View style={{ paddingVertical: 36, paddingHorizontal: 24 }}><Txt tone="muted" center>{children}</Txt></View>;
/** A hairline between two parts of a flat screen. */
export const Divider = () => <View style={{ height: 1, backgroundColor: C.line }} />;

export function Avatar({ url, name, size = 36 }: { url: string | null | undefined; name: string | null | undefined; size?: number }) {
  const src = media(url);
  const letter = (name ?? '?').trim().charAt(0).toUpperCase() || '?';
  return (
    <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.accentSoft, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
      {src ? <Image source={src} style={{ width: size, height: size }} contentFit="cover" accessibilityIgnoresInvertColors /> : <Text style={{ color: C.accent, fontWeight: '700', fontSize: size * 0.42 }}>{letter}</Text>}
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
/**
 * A screen body. `tabs`: the screen sits above the bottom bar (the bar is laid out below the screen, never over it),
 * so the last item only needs room to breathe; otherwise the screen clears the home indicator itself.
 */
export function Screen({ children, title, right, scroll = true, tabs, refreshing, onRefresh, footer, pad = true, onBack }: ScreenProps) {
  const insets = useSafeAreaInsets();
  const bottom = tabs ? 28 : insets.bottom + 28;
  const body = scroll ? (
    <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{ padding: pad ? 16 : 0, paddingBottom: footer ? 16 : bottom, gap: 16 }}
      refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.accent} colors={[C.accent]} progressBackgroundColor={C.card} /> : undefined}>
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

/** True when the member asked the system for less motion. */
export function useReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    let live = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((v) => { if (live) setReduced(v); }, () => undefined);
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setReduced);
    return () => { live = false; sub.remove(); };
  }, []);
  return reduced;
}

export const s = StyleSheet.create({
  // a card is for a discrete object (a post, a listing, a venue, a match proposal): white, a hairline, no shadow
  card: { backgroundColor: C.card, borderRadius: R, borderWidth: 1, borderColor: C.line, padding: 14, gap: 10 },
  section: { gap: 10, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: C.line },
  btn: { minHeight: 48, paddingHorizontal: 16, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnSmall: { minHeight: 40, paddingHorizontal: 12, paddingVertical: 6, borderRadius: 10 },
  iconBtn: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  chip: { minHeight: 40, paddingHorizontal: 14, borderRadius: 99, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center', justifyContent: 'center' },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, color: C.ink, paddingHorizontal: 14, fontSize: 16 },
  header: { alignItems: 'center', gap: 4, paddingHorizontal: 6, paddingBottom: 6, backgroundColor: C.bg, borderBottomWidth: 1, borderBottomColor: C.line },
  footer: { paddingHorizontal: 16, paddingTop: 10, gap: 8, backgroundColor: C.bg, borderTopWidth: 1, borderTopColor: C.line },
  badge: { position: 'absolute', top: 4, right: 2, minWidth: 18, height: 18, borderRadius: 9, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  badgeTxt: { color: C.onAccent, fontSize: 11, fontWeight: '700', fontVariant: ['tabular-nums'] },
  count: { minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.accent, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 },
  countTxt: { color: C.onAccent, fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
});
