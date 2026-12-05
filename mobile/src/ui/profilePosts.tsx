// A member's published clips as a three-column grid; each opens the post.
import { useCallback, useState } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import { router, useFocusEffect } from 'expo-router';
import type { Post } from '../../../web/src/client/api';
import { api, errorText, media, useApp } from '../lib/app';
import { Btn, C, Empty, H2, Loading, Notice, Txt } from './kit';

export function UserPosts({ username }: { username: string }) {
  const { t, x } = useApp();
  const s = x.social;
  const { width } = useWindowDimensions();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (cursor: string | null) => {
    setBusy(true);
    try {
      const r = await api.feed(cursor, username);
      setPosts((old) => (!cursor || !old ? r.posts : [...old, ...r.posts.filter((p) => !old.some((o) => o.id === p.id))]));
      setNext(r.next); setErr(null);
    } catch (e) { setErr(errorText(e, t, s.errors)); } finally { setBusy(false); }
  }, [username, t, s]);
  useFocusEffect(useCallback(() => { void load(null); }, [load]));
  const cell = (Math.min(width, 720) - 16 * 2 - 8 * 2) / 3;
  return (
    <View style={{ gap: 10 }}>
      <H2>{s.postsTitle}</H2>
      {!!err && <Notice tone="error">{err}</Notice>}
      {!posts && !err ? <Loading label={t.loading} /> : posts && posts.length === 0 ? <Empty>{s.noPosts}</Empty> : posts && (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {posts.map((p) => {
            const src = media(p.posterUrl);
            return (
              <Pressable key={p.id} accessibilityRole="button" accessibilityLabel={p.caption || s.postsTitle} testID="user-post" onPress={() => router.push(`/feed/post/${p.id}`)}
                style={({ pressed }) => [{ width: cell, height: cell * 1.3, borderRadius: 8, overflow: 'hidden', backgroundColor: C.black, alignItems: 'center', justifyContent: 'center' }, pressed && { opacity: 0.7 }]}>
                {src ? <Image source={src} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : <Ionicons name="play-circle-outline" size={30} color={C.onMedia} />}
                <View style={{ position: 'absolute', bottom: 5, left: 5, flexDirection: 'row', alignItems: 'center', gap: 3, backgroundColor: C.scrim, borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1 }}>
                  <Ionicons name="heart" size={11} color={C.onMedia} /><Txt size={12} weight="600" tone="onMedia" num>{p.likes}</Txt>
                </View>
              </Pressable>
            );
          })}
        </View>
      )}
      {!!next && <Btn label={s.morePosts} busy={busy} onPress={() => void load(next)} />}
    </View>
  );
}
