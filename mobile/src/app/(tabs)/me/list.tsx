// Followers or following of a member. On my own followers list I can remove a follower.
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ApiError, errorText, fill, useApp } from '../../../lib/app';
import { Avatar, Btn, C, Section, Chip, Empty, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { confirm } from '../../../ui/market';
import { profileApi, type ListedUser } from '@/features/profile';

export default function UserList() {
  const p = useLocalSearchParams<{ username: string; kind?: string }>();
  const { who, t, x, refresh } = useApp();
  const s = x.social;
  const { row } = useDir();
  const [kind, setKind] = useState<'followers' | 'following'>(p.kind === 'following' ? 'following' : 'followers');
  const [list, setList] = useState<ListedUser[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const mine = who.state === 'verified' && who.username === p.username;
  const load = useCallback(async () => {
    setList(null);
    try { setList((await profileApi.userList(p.username, kind)).users); setErr(null); } catch (e) {
      setErr(e instanceof ApiError && e.status === 403 ? s.listPrivate : errorText(e, t, s.errors));
    }
  }, [p.username, kind, t, s]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  const follow = async (u: ListedUser) => {
    setBusy(true); setErr(null);
    try {
      const r = await profileApi.follow(u.username, u.following === 'none');
      setList((old) => old?.map((o) => (o.username === u.username ? { ...o, following: r.following } : o)) ?? null);
    } catch (e) { setErr(errorText(e, t, s.errors)); } finally { setBusy(false); }
  };
  const remove = async (u: ListedUser) => {
    if (!(await confirm(fill(s.removeTitle, { name: u.name }), s.removeBody, s.removeDo, t.cancel, true))) return;
    setBusy(true); setErr(null);
    try { await profileApi.removeFollower(u.username); setList((old) => old?.filter((o) => o.username !== u.username) ?? null); void refresh(); } catch (e) { setErr(errorText(e, t, s.errors)); } finally { setBusy(false); }
  };
  const title = kind === 'followers' ? (mine ? s.myFollowersTitle : s.followersTitle) : (mine ? s.myFollowingTitle : s.followingTitle);
  const empty = kind === 'followers' ? (mine ? s.myNoFollowers : s.noFollowers) : (mine ? s.myNoFollowing : s.noFollowing);
  return (
    <Screen tabs title={fill(title, { name: `@${p.username}` })} onRefresh={() => void load()} refreshing={false}>
      <Row>
        <Chip label={s.followers} on={kind === 'followers'} onPress={() => setKind('followers')} />
        <Chip label={s.following} on={kind === 'following'} onPress={() => setKind('following')} />
      </Row>
      {!!err && <Notice tone="error">{err}</Notice>}
      {!list && !err ? <Loading label={t.loading} /> : list && list.length === 0 ? <Empty>{empty}</Empty> : list && (
        <Section style={{ gap: 0, paddingBottom: 0, borderBottomWidth: 0 }}>
          {list.map((u) => (
            <View key={u.username} style={{ flexDirection: row, alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
              <Pressable accessibilityRole="button" onPress={() => router.push(u.isMe ? '/me' : `/me/u/${u.username}`)} style={{ flexDirection: row, alignItems: 'center', gap: 10, flex: 1 }}>
                <Avatar url={u.avatarUrl} name={u.name} size={40} />
                <View style={{ flex: 1 }}>
                  <Txt weight="600" numberOfLines={1}>{u.name}</Txt>
                  <Small ltr>@{u.username}</Small>
                </View>
              </Pressable>
              {u.isMe ? <Small>{s.you}</Small> : mine && kind === 'followers'
                ? <Btn small kind="ghost" label={s.removeFollower} disabled={busy} onPress={() => void remove(u)} />
                : <Btn small kind={u.following === 'none' ? 'primary' : 'plain'} disabled={busy} label={u.following === 'active' ? s.followingNow : u.following === 'pending' ? s.requested : s.follow} onPress={() => void follow(u)} />}
            </View>
          ))}
        </Section>
      )}
    </Screen>
  );
}
