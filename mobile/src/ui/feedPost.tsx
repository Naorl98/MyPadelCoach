// Pieces of a feed post shared by the feed, the post screen and the composer: the clip, the like button,
// the author line, reporting, sending to a chat, and the upload of a clip in parts.
import { useCallback, useEffect, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ConvItem, Post } from '@/legacy/client/api';
import { clock } from '@/legacy/client/i18n';
import { uploads } from '@/core/services';
import { api, client, errorText, media, useApp } from '../lib/app';
import { Avatar, Btn, C, Card, IconBtn, Loading, Notice, Small, Txt, useDir } from './kit';

export { clock };
export const postLink = (id: string) => `${client.url('/')}#/p/${id}`;

/** The player itself. Mounted only for the clip that is playing, so a list of posts holds one player at most. */
function Player({ uri, headers, autoPlay, onPlayer, ratio }: { uri: string; headers?: Record<string, string>; autoPlay: boolean; onPlayer?: (p: VideoPlayer | null) => void; ratio: number }) {
  const player = useVideoPlayer(headers ? { uri, headers } : { uri }, (p) => { p.timeUpdateEventInterval = 0.25; if (autoPlay) p.play(); });
  useEffect(() => { onPlayer?.(player); return () => onPlayer?.(null); }, [player, onPlayer]);
  return <VideoView player={player} nativeControls contentFit="contain" style={{ width: '100%', aspectRatio: ratio, backgroundColor: C.black }} testID="clip-video" />;
}

/**
 * The clip of a post. `playing` false: the poster with a play badge, nothing is downloaded until the member taps.
 * `always`: the player is mounted from the start (post screen, where comments seek into it).
 */
export function Clip({ post, playing, onPlay, always, onPlayer }: { post: Post; playing?: boolean; onPlay?: () => void; always?: boolean; onPlayer?: (p: VideoPlayer | null) => void }) {
  const { x } = useApp();
  // tall phone clips are capped so the caption and the actions stay on screen
  const ratio = Math.max(0.7, post.width && post.height ? post.width / post.height : 16 / 9);
  const src = media(post.clipUrl);
  if (!src) return <View style={{ width: '100%', aspectRatio: ratio, backgroundColor: C.sunken, borderRadius: 12 }} />;
  return (
    <View style={{ width: '100%', aspectRatio: ratio, borderRadius: 12, overflow: 'hidden', backgroundColor: C.black }}>
      {always || playing ? <Player uri={src.uri} headers={Platform.OS === 'web' ? undefined : src.headers} autoPlay={!always} onPlayer={onPlayer} ratio={ratio} /> : (
        <Pressable accessibilityRole="button" accessibilityLabel={x.feed.play} onPress={onPlay} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} testID={`play-${post.id}`}>
          {!!post.posterUrl && <Image source={media(post.posterUrl)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="cover" />}
          <View style={{ width: 60, height: 60, borderRadius: 30, backgroundColor: C.scrim, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play" size={28} color={C.onMedia} style={{ marginLeft: 4 }} />
          </View>
          {!!post.duration && <View style={{ position: 'absolute', bottom: 8, right: 8, backgroundColor: C.scrim, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 1 }}><Txt size={12.5} weight="600" tone="onMedia" num ltr>{clock(post.duration)}</Txt></View>}
        </Pressable>
      )}
    </View>
  );
}

/** Author, court, and for the author's own unpublished post its status. */
export function PostHeader({ post, showStatus }: { post: Post; showStatus?: boolean }) {
  const { x } = useApp();
  const { row } = useDir();
  return (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
      <Pressable accessibilityRole="button" onPress={() => router.push(`/me/u/${post.author.username}`)} style={{ flexDirection: row, alignItems: 'center', gap: 10, flex: 1 }} testID={`author-${post.id}`}>
        <Avatar url={post.author.avatarUrl} name={post.author.name} size={38} />
        <View style={{ flex: 1 }}>
          <Txt weight="700" numberOfLines={1}>{post.author.name}</Txt>
          {!!post.court && <Small numberOfLines={1}>{post.court.name}</Small>}
        </View>
      </Pressable>
      {post.mine && (showStatus || post.status !== 'published') && (
        <View style={{ borderRadius: 999, borderWidth: 1, borderColor: post.status === 'failed' ? C.danger : C.line, paddingHorizontal: 10, paddingVertical: 3 }}>
          <Txt size={12.5} weight="600" tone={post.status === 'failed' ? 'danger' : post.status === 'published' ? 'accent' : 'muted'}>{x.feed.status[post.status]}</Txt>
        </View>
      )}
    </View>
  );
}

export function LikeBtn({ post, onChange }: { post: Post; onChange: (p: Post) => void }) {
  const { x } = useApp();
  const toggle = async () => {
    const want = !post.liked;
    onChange({ ...post, liked: want, likes: post.likes + (want ? 1 : -1) }); // optimistic; corrected by the answer
    try { const r = await api.like(post.id, want); onChange({ ...post, liked: r.liked, likes: r.likes }); } catch { onChange(post); }
  };
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ selected: post.liked }} accessibilityLabel={post.liked ? x.feed.unlike : x.feed.like} onPress={() => void toggle()} hitSlop={8}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 4 }} testID={`like-${post.id}`}>
      <Ionicons name={post.liked ? 'heart' : 'heart-outline'} size={24} color={post.liked ? C.accent : C.ink} />
      <Txt weight="600" num tone={post.liked ? 'accent' : 'ink'}>{post.likes}</Txt>
    </Pressable>
  );
}

/** Reasons to report a post or a comment. Sends on the tap of a reason. */
export function ReportBox({ type, id, onDone }: { type: 'post' | 'comment'; id: string; onDone: (sent: boolean) => void }) {
  const { x } = useApp();
  const { row } = useDir();
  const [sent, setSent] = useState(false);
  const send = async (reason: string) => { await api.flag(type, id, reason).catch(() => undefined); setSent(true); };
  if (sent) return <View style={{ gap: 8 }}><Notice tone="good">{x.post.reported}</Notice><Btn small label="OK" onPress={() => onDone(true)} /></View>;
  return (
    <Card style={{ gap: 8 }} testID={`report-${type}`}>
      <Txt weight="700">{x.post.reportTitle}</Txt>
      <View style={{ flexDirection: row, flexWrap: 'wrap', gap: 8 }}>
        {Object.entries(x.post.reasons as Record<string, string>).map(([k, label]) => <Btn key={k} small label={label} onPress={() => void send(k)} />)}
      </View>
      <Btn small kind="ghost" label={x.post.cancelReply} onPress={() => onDone(false)} />
    </Card>
  );
}

/** Pick one of the member's active conversations and send the clip there. */
export function ShareSheet({ postId, onClose }: { postId: string | null; onClose: () => void }) {
  const { t, x, locale } = useApp();
  const { row } = useDir();
  const insets = useSafeAreaInsets();
  const [items, setItems] = useState<ConvItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const deleted = locale === 'he' ? 'חשבון שנמחק' : 'Deleted account';
  useEffect(() => {
    if (!postId) return;
    setItems(null); setErr(null);
    api.chats().then((r) => setItems(r.conversations.filter((c) => c.state === 'active'))).catch((e) => setErr(errorText(e, t, x.chat.errors)));
  }, [postId, t, x.chat.errors]);
  const send = useCallback(async (c: ConvItem) => {
    if (!postId) return;
    setBusy(c.id); setErr(null);
    try { await api.chatSend(c.id, { postId }); onClose(); router.push(`/chat/${c.id}`); } catch (e) { setErr(errorText(e, t, x.chat.errors)); } finally { setBusy(null); }
  }, [postId, onClose, t, x.chat.errors]);
  return (
    <Modal visible={!!postId} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: C.backdrop }} onPress={onClose} accessibilityLabel={x.shell.close} />
      <View style={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: insets.bottom + 16, gap: 10, maxHeight: '70%' }} testID="share-sheet">
        <View style={{ flexDirection: row, alignItems: 'center' }}><Txt weight="800" size={18} style={{ flex: 1 }}>{x.chat.shareTitle}</Txt><IconBtn name="close" label={x.shell.close} onPress={onClose} /></View>
        <Small>{x.chat.shareHint}</Small>
        {!!err && <Notice tone="error">{err}</Notice>}
        {items === null && !err ? <Loading label={t.loading} /> : items && items.length === 0 ? <Small>{x.chat.shareNone}</Small> : (
          <ScrollView keyboardShouldPersistTaps="handled">
            {items?.map((c) => {
              const name = c.kind === 'group' ? c.title : c.peer?.name ?? c.peer?.username ?? deleted;
              return (
                <Pressable key={c.id} accessibilityRole="button" disabled={!!busy} onPress={() => void send(c)} style={{ flexDirection: row, alignItems: 'center', gap: 12, paddingVertical: 10, opacity: busy && busy !== c.id ? 0.5 : 1 }} testID={`share-to-${c.id}`}>
                  <Avatar url={null} name={name} size={40} />
                  <Txt weight="600" style={{ flex: 1 }} numberOfLines={1}>{name}</Txt>
                  <Ionicons name="send" size={18} color={C.accent} />
                </Pressable>
              );
            })}
          </ScrollView>
        )}
      </View>
    </Modal>
  );
}

// ---- upload of a clip: the same 16 MiB parts and retries as every other upload (core/upload) ---------------

export const FEED_MAX_FILE = 300 * 1024 * 1024;

/** Sends the file at `uri` as the source of post `postId`. `onSent` gets the bytes sent so far. Rejects with ApiError. */
export function uploadPostFile(uri: string, size: number, postId: string, partSize: number, onSent: (bytes: number) => void): Promise<void> {
  return uploads.putParts(`/api/posts/${postId}`, { uri, size }, partSize, { onSent });
}
