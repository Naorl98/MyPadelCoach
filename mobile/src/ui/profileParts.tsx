// Pieces the profile and settings screens share: the header, the three counts, the detail list, rows of a settings list.
import type { ReactNode } from 'react';
import { Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import type { Me, PublicProfile } from '../../../web/src/client/api';
import { useApp } from '../lib/app';
import { Avatar, C, Card, Small, Txt, useDir } from './kit';

export const fmtLevel = (level: number) => level.toFixed(1);
export const names = (s: string) => s.split(/[\s,]+/).map((v) => v.replace(/^@/, '')).filter(Boolean);

/** A short, readable name for a signed-in device, from the label the server kept (a user-agent string). */
export function deviceLabel(ua: string | null): string | null {
  if (!ua) return null;
  if (/vibora|expo|okhttp|CFNetwork|Darwin/i.test(ua)) return /Android|okhttp/i.test(ua) ? 'VolleyAlley · Android' : 'VolleyAlley · iPhone';
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser\//.test(ua) ? 'Samsung Internet' : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox' : /Chrome\/|CriOS\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  const os = /iPhone|iPod/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : null;
  return [browser, os].filter(Boolean).join(' · ') || null;
}

export function Tag({ children, icon }: { children: ReactNode; icon?: keyof typeof Ionicons.glyphMap }) {
  const { row } = useDir();
  return (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 4, backgroundColor: C.raised, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 3 }}>
      {!!icon && <Ionicons name={icon} size={12} color={C.muted} />}
      <Txt size={12.5} tone="muted">{children}</Txt>
    </View>
  );
}

export function LevelBadge({ level }: { level: number }) {
  const { x } = useApp();
  const { row } = useDir();
  const band = (x.level.bands as Record<string, string>)[String(Math.min(7, Math.max(1, Math.floor(level))))];
  return (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 6 }}>
      <Txt weight="800" tone="lime">{fmtLevel(level)}</Txt>
      <Txt size={14.5}>{band}</Txt>
    </View>
  );
}

export function ProfileHead({ name, username, avatarUrl, tags }: { name: string | null; username: string | null; avatarUrl: string | null; tags?: ReactNode }) {
  const { row } = useDir();
  return (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 14 }}>
      <Avatar url={avatarUrl} name={name} size={76} />
      <View style={{ flex: 1, gap: 4 }}>
        <Txt size={22} weight="800" numberOfLines={2}>{name ?? ''}</Txt>
        <View style={{ flexDirection: row, alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          {!!username && <Txt tone="muted" ltr>@{username}</Txt>}
          {tags}
        </View>
      </View>
    </View>
  );
}

/** Posts, followers, following. The two lists open only when the viewer may see them. */
export function Counts({ username, counts, links }: { username: string; counts: { followers: number; following: number; posts: number }; links: boolean }) {
  const { x } = useApp();
  const { row } = useDir();
  const cell = (n: number, label: string, kind?: 'followers' | 'following') => {
    const inner = <><Txt size={19} weight="800" center>{n}</Txt><Small center>{label}</Small></>;
    return kind && links
      ? <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${n}`} testID={`count-${kind}`} onPress={() => router.push({ pathname: '/me/list', params: { username, kind } })} style={({ pressed }) => [{ flex: 1, paddingVertical: 10 }, pressed && { opacity: 0.6 }]}>{inner}</Pressable>
      : <View style={{ flex: 1, paddingVertical: 10 }}>{inner}</View>;
  };
  return (
    <Card style={{ flexDirection: row, paddingVertical: 4 }}>
      {cell(counts.posts, x.social.posts)}
      {cell(counts.followers, x.social.followers, 'followers')}
      {cell(counts.following, x.social.following, 'following')}
    </Card>
  );
}

/** The detail fields of a profile. `vis` (my own profile only) marks what other members cannot see. */
export function Details({ p, vis }: { p: Me | PublicProfile; vis?: Record<string, boolean> }) {
  const { x } = useApp();
  const pr = x.profile;
  const { row } = useDir();
  const hid = (k: string) => (vis ? !vis[k] : false);
  const line = (key: string, label: string, value: ReactNode | null) => (
    <View key={key} style={{ flexDirection: row, alignItems: 'center', gap: 10, paddingVertical: 9, borderBottomWidth: 1, borderBottomColor: C.line }}>
      <Txt tone="muted" size={14.5} style={{ width: 96 }}>{label}</Txt>
      <View style={{ flex: 1 }}>{value === null ? <Txt tone="muted" size={14.5}>{pr.notSet}</Txt> : typeof value === 'string' ? <Txt size={15.5}>{value}</Txt> : value}</View>
      {hid(key) && <Tag icon="eye-off-outline">{pr.hidden}</Tag>}
    </View>
  );
  const pick = (map: Record<string, string>, v: string | null) => (v ? map[v] ?? v : null);
  return (
    <Card style={{ gap: 0, paddingVertical: 4 }}>
      {line('level', pr.level, p.level ? <LevelBadge level={p.level.level} /> : <Txt tone="muted" size={14.5}>{pr.noLevel}</Txt>)}
      {line('city', pr.city, p.city)}
      {line('hand', pr.hand, pick(pr.hands, p.hand))}
      {line('style', pr.style, pick(pr.styles, p.style))}
      {(vis || p.age !== null) && line('age', pr.age, p.age ? String(p.age) : null)}
      {(vis || p.gender !== null) && line('gender', pr.gender, pick(pr.genders, p.gender))}
      {(vis || p.courts !== null) && line('courts', pr.courts, p.courts?.length ? p.courts.map((c) => c.name).join(', ') : null)}
      {(vis || p.videoCount !== null) && line('videoCount', pr.videoCount, String(p.videoCount ?? 0))}
    </Card>
  );
}

/** One row of a settings list: a label, an optional count or value, and a chevron pointing onward. */
export function LinkRow({ label, onPress, count, value, danger, icon, testID, external }: { label: string; onPress: () => void; count?: number; value?: string; danger?: boolean; icon?: keyof typeof Ionicons.glyphMap; testID?: string; external?: boolean }) {
  const { row, rtl } = useDir();
  return (
    <Pressable accessibilityRole={external ? 'link' : 'button'} testID={testID} onPress={onPress} style={({ pressed }) => [{ flexDirection: row, alignItems: 'center', gap: 10, minHeight: 50, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }, pressed && { opacity: 0.6 }]}>
      {!!icon && <Ionicons name={icon} size={20} color={danger ? C.danger : C.muted} />}
      <Txt style={{ flex: 1 }} tone={danger ? 'danger' : 'ink'}>{label}</Txt>
      {!!value && <Small>{value}</Small>}
      {!!count && <View style={{ minWidth: 22, height: 22, borderRadius: 11, backgroundColor: C.lime, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6 }}><Txt size={12} weight="800" tone="onLime">{count}</Txt></View>}
      <Ionicons name={external ? 'open-outline' : rtl ? 'chevron-back' : 'chevron-forward'} size={18} color={C.muted} />
    </Pressable>
  );
}

export function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={{ gap: 6 }}>
      <Txt size={14} weight="700" tone="muted" accessibilityRole="header">{title}</Txt>
      <Card style={{ gap: 0, paddingVertical: 2 }}>{children}</Card>
    </View>
  );
}
