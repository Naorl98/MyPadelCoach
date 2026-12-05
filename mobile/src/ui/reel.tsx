// The highlight reel ("סרטון התדמית שלי") as it is watched: a 9:16 poster with a play button, then the video
// with sound and the system controls. Also the section of the member's own profile that leads to the editor.
import { useCallback, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { MyReel } from '../../../web/src/client/api';
import { clock } from '../../../web/src/client/i18n';
import { api, media, useApp } from '../lib/app';
import { Btn, C, H2, Row, Small, Txt } from './kit';
import { Tag } from './profileParts';

function Video({ uri, headers }: { uri: string; headers?: Record<string, string> }) {
  const player = useVideoPlayer(headers ? { uri, headers } : { uri }, (p) => { p.play(); });
  return <VideoView player={player} nativeControls contentFit="contain" style={{ width: '100%', height: '100%', backgroundColor: '#000' }} testID="reel-video" />;
}

/**
 * `id` names the render (its token, or when it was published). The links of one render are signed again on every
 * answer of the server; the first pair is kept for as long as `id` stays, so a refresh never restarts the video.
 */
export function ReelPlayer({ id, videoUrl, posterUrl, duration, label, width = 230 }: { id: string; videoUrl: string; posterUrl: string; duration?: number | null; label: string; width?: number }) {
  const kept = useRef({ id, videoUrl, posterUrl });
  const [playing, setPlaying] = useState<string | null>(null);
  if (kept.current.id !== id) kept.current = { id, videoUrl, posterUrl };
  const src = media(kept.current.videoUrl);
  const on = playing === id && !!src;
  return (
    <View style={{ width, maxWidth: '100%', aspectRatio: 9 / 16, alignSelf: 'center', borderRadius: 14, overflow: 'hidden', backgroundColor: '#000', borderWidth: 1, borderColor: C.line }}>
      {on && src ? <Video key={id} uri={src.uri} headers={Platform.OS === 'web' ? undefined : src.headers} /> : (
        <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => setPlaying(id)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} testID="reel-play">
          <Image source={media(kept.current.posterUrl)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} contentFit="cover" />
          <View style={{ width: 64, height: 64, borderRadius: 32, backgroundColor: 'rgba(7,19,14,0.72)', alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="play" size={30} color={C.lime} style={{ marginLeft: 4 }} />
          </View>
          {!!duration && <View style={{ position: 'absolute', bottom: 8, right: 8, backgroundColor: 'rgba(7,19,14,0.72)', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 2 }}><Txt size={12.5} weight="700">{clock(duration)}</Txt></View>}
        </Pressable>
      )}
    </View>
  );
}

/** My profile: nothing yet and the way to create one, or what is published, where the draft stands, and the way into the editor. */
export function MyReelSection() {
  const { x } = useApp();
  const r = x.reel;
  const [reel, setReel] = useState<MyReel | null | undefined>(undefined);
  useFocusEffect(useCallback(() => {
    let live = true;
    api.reel().then((v) => { if (live) setReel(v.reel); }, () => undefined);
    return () => { live = false; };
  }, []));
  const none = !reel || (reel.status === 'empty' && !reel.draft && !reel.published && reel.sources.length === 0);
  const open = () => router.push('/me/reel');
  return (
    <View style={{ gap: 10 }} testID="my-reel">
      <H2>{r.title}</H2>
      {reel === undefined ? null : none ? (
        <>
          <Small>{r.lede}</Small>
          <Btn kind="primary" icon="film-outline" label={r.create} testID="reel-create" onPress={open} />
        </>
      ) : (
        <>
          {!!reel.published && (
            <>
              <Row><Tag icon="checkmark-circle">{r.published}</Tag></Row>
              <ReelPlayer id={reel.published.token} videoUrl={reel.published.videoUrl} posterUrl={reel.published.posterUrl} duration={reel.published.duration} label={r.play} />
            </>
          )}
          {!(reel.draft?.published && reel.status === 'ready') && (
            <Small tone={reel.status === 'failed' ? 'danger' : 'muted'}>{`${r.draft}: ${r.status[reel.status] ?? ''}`}</Small>
          )}
          <Btn icon="create-outline" label={reel.published || reel.status !== 'ready' ? r.manage : r.openDraft} testID="reel-open" onPress={open} />
        </>
      )}
    </View>
  );
}
