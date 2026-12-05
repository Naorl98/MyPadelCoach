// New feed post from a video on the phone: choose the 2 to 60 seconds to keep, add a caption and a court,
// upload, then continue to the preview where the post is confirmed and published. The server cuts the clip.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, Pressable, View } from 'react-native';
import { File } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { router } from 'expo-router';
import { useVideoPlayer, VideoView } from 'expo-video';
import { errorText, fill, useApp } from '../../../lib/app';
import { Btn, C, Section, Chip, Field, H2, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { FEED_MAX_FILE, clock } from '../../../ui/feedPost';
import { feedApi } from '@/features/feed';
import { venuesApi, type Court } from '@/features/venues';

const CLIP_MIN_S = 2;
const CLIP_MAX_S = 60;
// Recording inside the app needs the microphone permission in app.json (expo-image-picker `microphonePermission`).
// Until it is declared, clips are recorded with the phone's camera app and chosen from the library.
const CAN_RECORD = false;

interface Picked { uri: string; name: string; size: number; type: string; duration: number }
interface Range { start: number; end: number }
const round = (n: number) => Math.round(n * 10) / 10;
const problem = (r: Range): 'long' | 'short' | null => (r.end - r.start > CLIP_MAX_S + 0.05 ? 'long' : r.end - r.start < CLIP_MIN_S ? 'short' : null);

/** Preview with start and end set from the playback position. The preview of the selection never plays past its end. */
function Trim({ uri, hint, value, onChange }: { uri: string; hint: number; value: Range; onChange: (r: Range) => void }) {
  const { x } = useApp();
  const { row } = useDir();
  const c = x.compose;
  const [dur, setDur] = useState(0);
  const stopAt = useRef<number | null>(null);
  const player = useVideoPlayer({ uri }, (p) => { p.timeUpdateEventInterval = 0.2; });
  const ready = useCallback((d: number) => {
    if (!isFinite(d) || d <= 0) return;
    setDur((old) => { if (!old) onChange({ start: 0, end: round(Math.min(d, 15)) }); return d; });
  }, [onChange]);
  useEffect(() => {
    if (hint > 0) ready(hint); // the picker already knows the length; the player confirms it
    const a = player.addListener('sourceLoad', (e) => ready(e.duration));
    const b = player.addListener('timeUpdate', (e) => { if (stopAt.current !== null && e.currentTime >= stopAt.current) { stopAt.current = null; player.pause(); } });
    return () => { a.remove(); b.remove(); };
  }, [player, hint, ready]);
  const here = () => { try { return round(player.currentTime); } catch { return 0; } };
  const set = (r: Partial<Range>) => {
    const next = { ...value, ...r };
    const max = dur || next.end;
    if (r.start !== undefined && next.end <= next.start) next.end = Math.min(max, next.start + CLIP_MIN_S);
    if (r.end !== undefined && next.end <= next.start) next.start = Math.max(0, next.end - CLIP_MIN_S);
    onChange({ start: round(Math.max(0, next.start)), end: round(Math.min(max, next.end)) });
  };
  const playSel = () => { try { player.currentTime = value.start; stopAt.current = value.end; player.play(); } catch { /* not loaded yet */ } };
  const nudge = (key: 'start' | 'end', by: number) => set({ [key]: value[key] + by });
  const p = problem(value);
  const edge = (key: 'start' | 'end', label: string, setLabel: string) => (
    <View style={{ flex: 1, gap: 6 }}>
      <Small>{label}</Small>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Pressable accessibilityRole="button" accessibilityLabel={`${label} -1`} hitSlop={6} onPress={() => nudge(key, -1)} style={st.step}><Txt weight="800">−</Txt></Pressable>
        <Txt weight="800" size={17} tone="accent" num ltr style={{ minWidth: 52, textAlign: 'center' }} testID={`trim-${key}`}>{clock(value[key])}</Txt>
        <Pressable accessibilityRole="button" accessibilityLabel={`${label} +1`} hitSlop={6} onPress={() => nudge(key, 1)} style={st.step}><Txt weight="800">+</Txt></Pressable>
      </View>
      <Btn small label={setLabel} onPress={() => set({ [key]: here() })} testID={`set-${key}`} />
    </View>
  );
  return (
    <View style={{ gap: 10 }}>
      <VideoView player={player} nativeControls contentFit="contain" style={{ width: '100%', aspectRatio: 16 / 9, backgroundColor: C.black, borderRadius: 12 }} />
      <View style={{ flexDirection: row, gap: 12 }}>
        {edge('start', c.start, c.setStart)}
        {edge('end', c.end, c.setEnd)}
      </View>
      <Txt tone={p ? 'danger' : 'ink'} size={14.5}>{p === 'long' ? fill(c.tooLong, { max: CLIP_MAX_S }) : p === 'short' ? fill(c.tooShort, { min: CLIP_MIN_S }) : fill(c.length, { n: (value.end - value.start).toFixed(1) })}</Txt>
      <Btn small icon="play" label={c.playSel} onPress={playSel} />
    </View>
  );
}
const st = { step: { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center' as const, justifyContent: 'center' as const } };

export default function Compose() {
  const { t, x } = useApp();
  const c = x.compose;
  const [file, setFile] = useState<Picked | null>(null);
  const [range, setRange] = useState<Range>({ start: 0, end: 0 });
  const [caption, setCaption] = useState('');
  const [courts, setCourts] = useState<Court[]>([]);
  const [courtId, setCourtId] = useState('');
  const [courtQ, setCourtQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const id = setTimeout(() => { venuesApi.courts(courtQ.trim()).then((r) => { if (live) setCourts(r.courts.filter((v) => v.status !== 'suggested')); }).catch(() => undefined); }, courtQ ? 250 : 0);
    return () => { live = false; clearTimeout(id); };
  }, [courtQ]);

  const pick = async (from: 'library' | 'camera') => {
    setErr(null);
    try {
      if (from === 'camera' && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return setErr(x.market.errors?.permission ?? t.errors.network);
      const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['videos'], allowsMultipleSelection: false, quality: 1 };
      const r = from === 'camera' ? await ImagePicker.launchCameraAsync({ ...opts, videoMaxDuration: 300 }) : await ImagePicker.launchImageLibraryAsync(opts);
      const a = r.canceled ? null : r.assets?.[0];
      if (!a) return;
      const name = a.fileName ?? `clip.${(a.mimeType ?? '').includes('quicktime') ? 'mov' : 'mp4'}`;
      const type = a.mimeType ?? (name.toLowerCase().endsWith('.mov') ? 'video/quicktime' : 'video/mp4');
      const ext = name.toLowerCase().split('.').pop() ?? '';
      if (!['mp4', 'mov', 'm4v'].includes(ext) && !type.startsWith('video/')) return setErr(c.errors.unsupported_type);
      let size = a.fileSize ?? 0;
      if (!size) size = Platform.OS === 'web' ? (await (await fetch(a.uri)).blob()).size : new File(a.uri).size ?? 0;
      if (!size) return setErr(c.errors.unsupported_type);
      if (size > FEED_MAX_FILE) return setErr(c.errors.file_too_large);
      setRange({ start: 0, end: 0 });
      setFile({ uri: a.uri, name, size, type, duration: a.duration ? a.duration / 1000 : 0 });
    } catch { setErr(c.errors.unsupported_type); }
  };
  const submit = async () => {
    if (!file) return;
    setBusy(true); setErr(null);
    try {
      const made = await feedApi.createPost({ origin: 'upload', filename: file.name, size: file.size, contentType: file.type, start: range.start, end: range.end, caption: caption.trim(), courtId: courtId || null });
      setPct(0);
      await feedApi.uploadPostFile(made.id, { uri: file.uri, size: file.size }, made.partSize ?? file.size, (sent) => setPct(Math.min(100, Math.round((sent / file.size) * 100))));
      await feedApi.completePost(made.id);
      router.replace(`/feed/post/${made.id}`);
    } catch (e) {
      setErr(errorText(e, t, c.errors));
      setBusy(false); setPct(null);
    }
  };
  const ready = !!file && range.end > range.start && !problem(range);
  const chosen = courts.find((v) => v.id === courtId);
  return (
    <Screen tabs title={c.title} footer={file ? <Btn kind="primary" busy={busy} disabled={!ready} label={pct !== null ? fill(c.uploading, { pct }) : c.next} onPress={() => void submit()} testID="compose-next" /> : undefined}>
      <Section style={{ gap: 10 }}>
        {!!file && <Txt weight="700" numberOfLines={1}>{file.name}</Txt>}
        <Row wrap>
          <Btn kind={file ? 'plain' : 'primary'} icon="film-outline" label={c.pick} disabled={busy} onPress={() => void pick('library')} testID="pick-video" />
          {CAN_RECORD && <Btn icon="videocam-outline" label={x.market.shoot} disabled={busy} onPress={() => void pick('camera')} testID="record-video" />}
        </Row>
        <Small>{c.pickHint}</Small>
      </Section>
      {!!file && (
        <Section style={{ gap: 10 }}>
          <H2>{c.trim}</H2>
          <Small>{fill(c.trimHint, { min: CLIP_MIN_S, max: CLIP_MAX_S })}</Small>
          <Trim key={file.uri} uri={file.uri} hint={file.duration} value={range} onChange={setRange} />
        </Section>
      )}
      {!!file && (
        <Section style={{ gap: 10 }}>
          <Field label={`${c.caption} (${x.profile.optional})`} hint={c.captionHint} value={caption} onChangeText={setCaption} multiline maxLength={500} testID="compose-caption" />
          {chosen ? (
            <Row><Txt weight="700" style={{ flex: 1 }}>{chosen.name}{chosen.city ? `, ${chosen.city}` : ''}</Txt><Btn small kind="ghost" icon="close" label={c.noCourt} onPress={() => setCourtId('')} /></Row>
          ) : (
            <>
              <Field label={c.court} value={courtQ} onChangeText={setCourtQ} autoCorrect={false} />
              <Row wrap>
                <Chip label={c.noCourt} on={!courtId} onPress={() => setCourtId('')} />
                {courts.slice(0, 8).map((v) => <Chip key={v.id} label={v.city ? `${v.name}, ${v.city}` : v.name} onPress={() => setCourtId(v.id)} />)}
              </Row>
            </>
          )}
        </Section>
      )}
      {!!file && <Small>{c.privacy}</Small>}
      {!!err && <Notice tone="error">{err}</Notice>}
      {pct !== null && (
        <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }} style={{ height: 8, borderRadius: 4, backgroundColor: C.sunken, overflow: 'hidden' }} testID="upload-progress">
          <View style={{ width: `${pct}%`, height: 8, backgroundColor: C.accent }} />
        </View>
      )}
    </Screen>
  );
}
