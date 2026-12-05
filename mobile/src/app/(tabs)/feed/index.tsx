// The feed: published clips from the community, and the member's own posts in every state.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, Share, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect } from 'expo-router';
import type { Post } from '../../../../../web/src/client/api';
import { api, errorText, fill, useApp } from '../../../lib/app';
import { Btn, C, Chip, Empty, H1, IconBtn, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { TopBar } from '../../../ui/TopBar';
import { Clip, LikeBtn, PostHeader, ReportBox, ShareSheet, postLink } from '../../../ui/feedPost';
import { confirm } from '../../../ui/market';

function PostCard({ post, playing, onPlay, onChange, onShare, onGone }: { post: Post; playing: boolean; onPlay: () => void; onChange: (p: Post) => void; onShare: () => void; onGone: () => void }) {
  const { t, x } = useApp();
  const { row } = useDir();
  const [reporting, setReporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const open = () => router.push(`/feed/post/${post.id}`);
  const del = async () => {
    if (!(await confirm(x.post.delete, x.post.deleteConfirm, x.post.delete, t.cancel, true))) return;
    try { await api.deletePost(post.id); onGone(); } catch { /* the card stays; the post screen shows the reason */ }
  };
  const copy = async () => { try { await Clipboard.setStringAsync(postLink(post.id)); setCopied(true); setTimeout(() => setCopied(false), 2500); } catch { /* nothing copied */ } };
  const published = post.status === 'published';
  return (
    <View style={{ gap: 12, paddingBottom: 12, borderBottomWidth: 1, borderBottomColor: C.line }} testID={`post-${post.id}`}>
      <PostHeader post={post} />
      <Clip post={post} playing={playing} onPlay={onPlay} />
      {!!post.caption && <Txt>{post.caption}</Txt>}
      <View style={{ flexDirection: row, alignItems: 'center', gap: 12 }}>
        {published && <LikeBtn post={post} onChange={onChange} />}
        <Pressable accessibilityRole="button" accessibilityLabel={fill(x.feed.commentsN, { n: post.comments })} onPress={open} hitSlop={8} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 }} testID={`comments-${post.id}`}>
          <Ionicons name="chatbox-outline" size={22} color={C.ink} />
          <Txt weight="600" num>{post.comments}</Txt>
        </Pressable>
        {post.findings.length > 0 && <Small tone="accent">{`${x.post.aiFindings} ${post.findings.length}`}</Small>}
        <View style={{ flex: 1 }} />
        {published && <IconBtn name="paper-plane-outline" label={x.post.toChat} onPress={onShare} />}
        {published && <IconBtn name={copied ? 'checkmark' : 'link-outline'} label={copied ? x.post.linkCopied : x.post.copyLink} color={copied ? C.accent : C.ink} onPress={() => void copy()} />}
        {published && <IconBtn name="share-outline" label={x.post.share} onPress={() => void Share.share({ message: postLink(post.id) }).catch(() => undefined)} />}
        {post.mine ? <IconBtn name="trash-outline" label={x.post.delete} color={C.danger} onPress={() => void del()} /> : <IconBtn name="flag-outline" label={x.post.report} onPress={() => setReporting(true)} />}
      </View>
      {copied && <Small>{x.post.linkNote}</Small>}
      {reporting && <ReportBox type="post" id={post.id} onDone={(sent) => { setReporting(false); if (sent) onGone(); }} />}
      {!published && <Btn small label={x.feed.open} onPress={open} />}
    </View>
  );
}

export default function Feed() {
  const { t, x } = useApp();
  const [tab, setTab] = useState<'all' | 'mine'>('all');
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [playing, setPlaying] = useState<string | null>(null);
  const [sharing, setSharing] = useState<string | null>(null);
  const gen = useRef(0);
  const load = useCallback(async (cursor: string | null, reset: boolean) => {
    const g = ++gen.current;
    setBusy(true);
    try {
      const r = tab === 'mine' ? { ...(await api.myPosts()), next: null } : await api.feed(cursor);
      if (g !== gen.current) return;
      setPosts((old) => (reset || !old ? r.posts : [...old, ...r.posts.filter((p) => !old.some((o) => o.id === p.id))]));
      setNext(r.next);
      setErr(null);
    } catch (e) { if (g === gen.current) setErr(errorText(e, t)); } finally { if (g === gen.current) setBusy(false); }
  }, [tab, t]);
  useEffect(() => { setPosts(null); setPlaying(null); }, [tab]);
  // coming back from a post (a like, a new comment, a deletion) shows the current state; leaving stops the clip
  useFocusEffect(useCallback(() => { void load(null, true); return () => setPlaying(null); }, [load]));
  const patch = (p: Post) => setPosts((old) => old?.map((o) => (o.id === p.id ? p : o)) ?? null);
  const drop = (id: string) => setPosts((old) => old?.filter((o) => o.id !== id) ?? null);
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar />
      <Screen tabs refreshing={busy && posts !== null} onRefresh={() => void load(null, true)}>
        <Row><H1 style={{ flex: 1 }}>{x.feed.title}</H1><Btn kind="primary" small icon="add" label={x.feed.newPost} onPress={() => router.push('/feed/compose')} testID="new-post" /></Row>
        <Row><Chip label={x.feed.all} on={tab === 'all'} onPress={() => setTab('all')} /><Chip label={x.feed.mine} on={tab === 'mine'} onPress={() => setTab('mine')} /></Row>
        {!!err && <View style={{ gap: 8 }}><Notice tone="error">{err}</Notice><Btn small label={t.retry} onPress={() => void load(null, true)} /></View>}
        {posts === null && !err ? <Loading label={t.loading} /> : posts && posts.length === 0 ? <Empty>{tab === 'mine' ? x.feed.emptyMine : x.feed.empty}</Empty> : (
          <View style={{ gap: 20 }}>
            {posts?.map((p) => <PostCard key={p.id} post={p} playing={playing === p.id} onPlay={() => setPlaying(p.id)} onChange={patch} onShare={() => setSharing(p.id)} onGone={() => drop(p.id)} />)}
          </View>
        )}
        {!!next && <Btn label={x.feed.more} busy={busy} onPress={() => void load(next, false)} />}
      </Screen>
      <ShareSheet postId={sharing} onClose={() => setSharing(null)} />
    </View>
  );
}
