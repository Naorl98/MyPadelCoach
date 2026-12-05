// One post: the clip, the coach's findings, likes, sharing, and the community's comments and timestamped feedback.
// The author's own unpublished post shows its status, a preview, and the confirmation before it is published.
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import { Pressable, ScrollView, Share, Switch, TextInput, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { VideoPlayer } from 'expo-video';
import { ApiError, errorText, fill, useApp } from '../../../../lib/app';
import { Avatar, Btn, C, Card, Field, H2, IconBtn, Loading, Notice, Row, Screen, Section, Small, Txt, useDir } from '../../../../ui/kit';
import { Clip, LikeBtn, PostHeader, ReportBox, ShareSheet, clock, postLink } from '../../../../ui/feedPost';
import { confirm } from '../../../../ui/market';
import { feedApi, type Comment, type Post } from '@/features/feed';

export default function PostScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, x } = useApp();
  const { row, rtl } = useDir();
  const [post, setPost] = useState<Post | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rights, setRights] = useState(false);
  const [waited, setWaited] = useState(0);
  const [editing, setEditing] = useState(false);
  const [caption, setCaption] = useState('');
  const [reporting, setReporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const [sharing, setSharing] = useState(false);
  // comments
  const [list, setList] = useState<Comment[]>([]);
  const [body, setBody] = useState('');
  const [replyTo, setReplyTo] = useState<Comment | null>(null);
  const [atOn, setAtOn] = useState(false);
  const [at, setAt] = useState(0);
  const [reportingC, setReportingC] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [cerr, setCerr] = useState<string | null>(null);
  const player = useRef<VideoPlayer | null>(null);
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const input = useRef<ComponentRef<typeof TextInput>>(null);
  const onPlayer = useCallback((p: VideoPlayer | null) => { player.current = p; }, []);
  const now = () => { try { return Math.round((player.current?.currentTime ?? 0) * 10) / 10; } catch { return 0; } };

  const load = useCallback(async (): Promise<Post | null> => {
    try { const r = await feedApi.post(id); setPost(r.post); setErr(null); return r.post; } catch (e) {
      if (e instanceof ApiError && e.status === 404) setGone(true); else setErr(errorText(e, t));
      return null;
    }
  }, [id, t]);
  const loadComments = useCallback(async () => {
    const all: Comment[] = [];
    let after = 0;
    for (let i = 0; i < 10; i++) {
      const r = await feedApi.comments(id, after);
      all.push(...r.comments);
      if (!r.next) break;
      after = r.next;
    }
    setList(all);
    setPost((p) => (p ? { ...p, comments: all.filter((c) => !c.deleted).length } : p));
  }, [id]);

  // poll only while the clip is being cut, and only while this screen is in front
  useFocusEffect(useCallback(() => {
    let alive = true, n = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const p = await load();
      if (!alive) return;
      if (p && (p.status === 'processing' || p.status === 'uploading')) { n += 1; setWaited(n); timer = setTimeout(tick, Math.min(15000, 3000 + n * 1000)); }
    };
    void tick();
    return () => { alive = false; if (timer) clearTimeout(timer); try { player.current?.pause(); } catch { /* player already released */ } };
  }, [load]));
  const isPublished = post?.status === 'published';
  useEffect(() => { if (isPublished) loadComments().catch(() => undefined); }, [isPublished, loadComments]);

  const act = async (f: () => Promise<unknown>) => { setBusy(true); try { await f(); await load(); } catch (e) { setErr(errorText(e, t, x.compose.errors)); } finally { setBusy(false); } };
  const del = async () => {
    if (!post || !(await confirm(x.post.delete, x.post.deleteConfirm, x.post.delete, t.cancel, true))) return;
    try { await feedApi.deletePost(post.id); router.dismissTo('/feed'); } catch (e) { setErr(errorText(e, t)); }
  };
  const seek = (s: number) => {
    const p = player.current;
    if (!p) return;
    try { p.currentTime = s; p.play(); } catch { /* player not ready yet */ }
    scroller.current?.scrollTo({ y: 0, animated: true });
  };
  const send = async () => {
    if (!post || !body.trim() || sending) return;
    setSending(true); setCerr(null);
    const feedback = !replyTo && atOn;
    try {
      await feedApi.addComment(post.id, { body: body.trim(), parentId: replyTo?.id ?? null, kind: feedback ? 'feedback' : 'comment', atS: feedback ? at : null });
      setBody(''); setReplyTo(null); setAtOn(false);
      await loadComments();
    } catch (e) { setCerr(errorText(e, t)); } finally { setSending(false); }
  };

  if (gone) return <Screen tabs title={x.feed.title}><Notice tone="warn">{x.post.notFound}</Notice></Screen>;
  if (!post) return <Screen tabs title={x.feed.title}>{err ? <Notice tone="error">{err}</Notice> : <Loading label={t.loading} />}</Screen>;

  const stamp = (s: number, key?: string) => (
    <Pressable key={key} accessibilityRole="button" accessibilityLabel={fill(x.post.seek, { t: clock(s) })} onPress={() => seek(s)} hitSlop={8}
      style={{ borderRadius: 8, backgroundColor: C.accentSoft, paddingHorizontal: 8, paddingVertical: 2 }} testID={`seek-${Math.round(s * 10)}`}>
      <Txt size={13} weight="700" tone="accent" num ltr>{clock(s)}</Txt>
    </Pressable>
  );
  const findings = post.findings.length > 0 && (
    <Card style={{ gap: 10 }}>
      <H2>{`${x.aiCoach} · ${x.post.aiFindings}`}</H2>
      <Small>{x.post.aiNote}</Small>
      {post.findings.map((f, i) => (
        <View key={i} style={{ gap: 4, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.line }}>
          <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}><Txt weight="700" style={{ flex: 1 }}>{f.title}</Txt>{stamp(f.start)}</View>
          <Txt size={14.5}>{f.interpretation}</Txt>
          <Txt size={14.5} weight="600">{f.action}</Txt>
        </View>
      ))}
    </Card>
  );

  // ---- the author's own unpublished post: status, preview, confirmation ----
  if (post.mine && post.status !== 'published') {
    const working = post.status === 'processing' || post.status === 'uploading';
    return (
      <Screen tabs title={x.post.previewTitle}>
        <PostHeader post={post} showStatus />
        {!!err && <Notice tone="error">{err}</Notice>}
        {working && <View style={{ gap: 6 }}><Loading /><Notice>{waited > 12 ? x.post.processingSlow : x.post.processing}</Notice></View>}
        {post.status === 'failed' && (
          <View style={{ gap: 8 }}>
            <Notice tone="error">{post.statusDetail === 'source_gone' ? x.post.failedGone : x.post.failed}</Notice>
            {post.statusDetail !== 'source_gone' && <Btn small busy={busy} label={x.post.retry} onPress={() => void act(() => feedApi.retryPost(post.id))} />}
          </View>
        )}
        {!!post.clipUrl && (
          <>
            <Small>{post.status === 'unpublished' ? x.post.unpublishedNote : fill(x.post.previewBody, { n: (post.duration ?? 0).toFixed(1) })}</Small>
            <Clip post={post} always onPlayer={onPlayer} />
            {!!post.caption && <Txt>{post.caption}</Txt>}
            {findings}
            <View style={{ flexDirection: row, alignItems: 'center', gap: 12 }}>
              <Switch value={rights} onValueChange={setRights} trackColor={{ true: C.accent, false: C.line }} thumbColor={C.card} accessibilityLabel={x.post.rights} testID="rights" />
              <Txt size={14.5} style={{ flex: 1 }}>{x.post.rights}</Txt>
            </View>
            <Btn kind="primary" busy={busy} disabled={!rights} label={post.status === 'unpublished' ? x.post.republish : x.post.publish} onPress={() => void act(() => feedApi.publishPost(post.id))} testID="publish" />
          </>
        )}
        <Btn kind="danger" label={x.post.delete} onPress={() => void del()} />
      </Screen>
    );
  }

  // ---- a published post ----
  const copy = async () => { try { await Clipboard.setStringAsync(postLink(post.id)); setCopied(true); } catch { /* nothing copied */ } };
  const top = list.filter((c) => !c.parentId);
  const item = (c: Comment, child: boolean) => (
    <View key={c.id} style={[{ gap: 6, paddingVertical: 10 }, child ? (rtl ? { paddingRight: 28 } : { paddingLeft: 28 }) : { borderTopWidth: 1, borderTopColor: C.line }]} testID={`comment-${c.id}`}>
      <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
        <Pressable accessibilityRole="button" onPress={() => router.push(`/me/u/${c.author.username}`)} style={{ flexDirection: row, alignItems: 'center', gap: 8, flex: 1 }}>
          <Avatar url={c.author.avatarUrl} name={c.author.name} size={28} />
          <Txt weight="700" size={14.5} numberOfLines={1} style={{ flexShrink: 1 }}>{c.author.name}</Txt>
        </Pressable>
        {c.kind === 'feedback' && c.atS !== null && !c.deleted && stamp(c.atS)}
      </View>
      {c.deleted ? <Small>{x.post.deleted}</Small> : <Txt selectable>{c.body}</Txt>}
      {!c.deleted && (
        <View style={{ flexDirection: row, gap: 18 }}>
          {!child && <Pressable accessibilityRole="button" hitSlop={8} onPress={() => { setReplyTo(c); input.current?.focus(); }}><Small tone="accent">{x.post.reply}</Small></Pressable>}
          {(c.mine || post.mine) && <Pressable accessibilityRole="button" hitSlop={8} onPress={() => void feedApi.deleteComment(c.id).catch(() => undefined).then(loadComments)}><Small tone="danger">{x.post.deleteComment}</Small></Pressable>}
          {!c.mine && <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setReportingC(c.id)}><Small>{x.post.report}</Small></Pressable>}
        </View>
      )}
      {reportingC === c.id && <ReportBox type="comment" id={c.id} onDone={(sent) => { setReportingC(null); if (sent) void loadComments(); }} />}
      {!child && list.filter((r) => r.parentId === c.id).map((r) => item(r, true))}
    </View>
  );
  const composer = (
    <View style={{ gap: 6 }}>
      {replyTo ? (
        <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
          <Small style={{ flex: 1 }}>{fill(x.post.replyTo, { name: replyTo.author.name })}</Small>
          <Pressable accessibilityRole="button" hitSlop={8} onPress={() => setReplyTo(null)}><Small tone="accent">{x.post.cancelReply}</Small></Pressable>
        </View>
      ) : (
        <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
          <Switch value={atOn} onValueChange={(v) => { setAt(now()); setAtOn(v); }} trackColor={{ true: C.accent, false: C.line }} thumbColor={C.card} accessibilityLabel={fill(x.post.feedbackToggle, { t: clock(at) })} testID="feedback-toggle" />
          <Small style={{ flex: 1 }}>{fill(x.post.feedbackToggle, { t: clock(atOn ? at : now()) })}</Small>
        </View>
      )}
      {!!cerr && <Notice tone="error">{cerr}</Notice>}
      <View style={{ flexDirection: row, gap: 8, alignItems: 'flex-end' }}>
        <TextInput ref={input} value={body} onChangeText={setBody} placeholder={x.post.addComment} placeholderTextColor={C.muted} accessibilityLabel={x.post.addComment} multiline maxLength={500} testID="comment-input"
          style={{ flex: 1, minHeight: 44, maxHeight: 120, borderRadius: 22, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, color: C.ink, paddingHorizontal: 16, paddingVertical: 10, fontSize: 16, textAlign: rtl ? 'right' : 'left' }} />
        <IconBtn name="send" label={x.post.send} color={body.trim() && !sending ? C.accent : C.muted} onPress={() => void send()} />
      </View>
    </View>
  );
  return (
    <Screen tabs title={post.author.name} scroll={false} footer={composer}>
      <ScrollView ref={scroller} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={{ padding: 16, paddingBottom: 28, gap: 16 }}>
        <PostHeader post={post} showStatus />
        {!!err && <Notice tone="error">{err}</Notice>}
        <Clip post={post} always onPlayer={onPlayer} />
        {editing ? (
          <View style={{ gap: 8 }}>
            <Field label={x.post.editCaption} value={caption} onChangeText={setCaption} multiline maxLength={500} />
            <Row><Btn small kind="primary" busy={busy} label={x.post.saveCaption} onPress={() => void act(async () => { await feedApi.patchPost(post.id, { caption }); setEditing(false); })} /><Btn small label={t.cancel} onPress={() => setEditing(false)} /></Row>
          </View>
        ) : !!post.caption && <Txt>{post.caption}</Txt>}
        <View style={{ flexDirection: row, alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <LikeBtn post={post} onChange={setPost} />
          <View style={{ flex: 1 }} />
          <IconBtn name="paper-plane-outline" label={x.post.toChat} onPress={() => setSharing(true)} />
          <IconBtn name={copied ? 'checkmark' : 'link-outline'} label={copied ? x.post.linkCopied : x.post.copyLink} color={copied ? C.accent : C.ink} onPress={() => void copy()} />
          <IconBtn name="share-outline" label={x.post.share} onPress={() => void Share.share({ message: postLink(post.id) }).catch(() => undefined)} />
          {!post.mine && <IconBtn name="flag-outline" label={x.post.report} onPress={() => setReporting(true)} />}
        </View>
        {copied && <Small>{x.post.linkNote}</Small>}
        {reporting && <ReportBox type="post" id={post.id} onDone={() => setReporting(false)} />}
        {findings}
        <View style={{ gap: 4 }}>
          <H2>{x.post.community}</H2>
          <Small>{x.post.communityNote}</Small>
          {top.length === 0 && <Txt tone="muted" style={{ paddingVertical: 10 }}>{x.post.noComments}</Txt>}
          {top.map((c) => item(c, false))}
        </View>
        {post.mine && (
          <Section style={{ gap: 8 }}>
            <Txt weight="700">{x.feed.mine}</Txt>
            <Btn small label={x.post.editCaption} onPress={() => { setCaption(post.caption); setEditing(true); scroller.current?.scrollTo({ y: 0, animated: true }); }} />
            <Btn small busy={busy} label={x.post.unpublish} onPress={async () => { if (await confirm(x.post.unpublish, x.post.unpublishConfirm, x.post.unpublish, t.cancel)) void act(() => feedApi.unpublishPost(post.id)); }} />
            <Btn small kind="danger" label={x.post.delete} onPress={() => void del()} />
          </Section>
        )}
      </ScrollView>
      <ShareSheet postId={sharing ? post.id : null} onClose={() => setSharing(false)} />
    </Screen>
  );
}
