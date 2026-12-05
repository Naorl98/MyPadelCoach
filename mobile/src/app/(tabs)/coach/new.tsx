// A new analysis: choose or record a match video, say what it is, and upload it (resumable, with progress).
import { useEffect, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import type { Mode } from '../../../../../web/src/client/api';
import { ApiError, api, useApp } from '../../../lib/app';
import { cancel, canceller, Cancelled, pendingUploadFor, pickVideo, uploadVideo, validateVideo, type Canceller, type PickedVideo } from '../../../lib/videoUpload';
import { Btn, C, Card, Chip, H2, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { Bar, clock, mb } from '../../../ui/coachParts';

const MODES: Mode[] = ['bad', 'good', 'open', 'points', 'match'];
const FOCUS = ['positioning', 'recovery', 'coordination', 'footwork'] as const;

export default function NewAnalysis() {
  const { t, x, locale } = useApp();
  const { row } = useDir();
  const [file, setFile] = useState<PickedVideo | null>(null);
  const [resume, setResume] = useState(false);
  const [mode, setMode] = useState<Mode>('open');
  const [focus, setFocus] = useState<string[]>([]);
  const [level, setLevel] = useState<'beginner' | 'advanced'>('beginner');
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ sent: number; total: number; resumed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [noStorage, setNoStorage] = useState(false);
  const stop = useRef<Canceller | null>(null);
  useEffect(() => { api.health().then((h) => setNoStorage(h.storage === false)).catch(() => undefined); }, []);
  // leaving the screen stops the transfer; the parts already sent stay on the server
  useEffect(() => () => { if (stop.current) cancel(stop.current); }, []);

  const pick = async (from: 'camera' | 'library') => {
    setProblem(null); setProgress(null);
    let v: PickedVideo | null;
    try { v = await pickVideo(from); }
    catch { return setProblem(locale === 'he' ? 'אין הרשאה למצלמה. אפשר לאשר אותה בהגדרות המכשיר.' : 'Camera access was refused. You can allow it in the device settings.'); }
    if (!v) return;
    const p = validateVideo(v);
    if (p) { setFile(null); return setProblem(t.errors[p]); }
    setFile(v);
    setResume(!!(await pendingUploadFor(v)));
  };

  const start = async () => {
    if (!file) return;
    setBusy(true); setProblem(null);
    const c = canceller();
    stop.current = c;
    try {
      const id = await uploadVideo(file, { mode, focus, level, cancel: c, onProgress: (p) => setProgress({ sent: p.sentBytes, total: p.totalBytes, resumed: p.resumed }) });
      router.replace(`/coach/${id}`);
    } catch (e) {
      if (e instanceof Cancelled) setProblem(t.uploadPaused);
      else if (e instanceof ApiError && e.status === 0) setProblem(`${t.errors.network} ${t.uploadPaused}`);
      else if (e instanceof ApiError && e.code === 'storage_unavailable') setProblem(t.errors.storage);
      else if (e instanceof ApiError && e.code === 'unsupported_type') setProblem(t.errors.type);
      else if (e instanceof ApiError && e.code === 'file_too_large') setProblem(t.errors.size);
      else setProblem(`${t.errors.generic} ${t.uploadPaused}`);
    } finally { stop.current = null; setBusy(false); }
  };

  const pct = progress ? Math.floor((progress.sent / Math.max(progress.total, 1)) * 100) : 0;
  const footer = busy
    ? <Btn testID="upload-cancel" label={t.cancel} onPress={() => { if (stop.current) cancel(stop.current); }} />
    : <Btn testID="upload-start" kind="primary" disabled={!file} label={t.startUpload} onPress={() => void start()} />;
  return (
    <Screen tabs title={t.newAnalysis} footer={footer}>
      {noStorage && <Notice tone="error">{t.errors.storage}</Notice>}
      <Card style={{ alignItems: 'center', borderStyle: 'dashed', borderColor: file ? C.accent : C.line }}>
        <Txt weight="700" center numberOfLines={2}>{file ? file.name : t.chooseVideo}</Txt>
        <Small center ltr={!!file}>{file ? `${mb(file.size)} MB${file.duration ? ` · ${clock(file.duration)}` : ''}` : t.chooseHint}</Small>
        <Row wrap style={{ justifyContent: 'center' }}>
          <Btn testID="pick-library" icon="film-outline" disabled={busy} label={x.market.pick} onPress={() => void pick('library')} />
          <Btn testID="pick-camera" icon="videocam-outline" disabled={busy} label={x.market.shoot} onPress={() => void pick('camera')} />
        </Row>
      </Card>
      {!!file && !busy && resume && <Notice>{t.uploadResumeFound}</Notice>}

      <H2>{t.whatIsIt}</H2>
      <View style={{ gap: 8, opacity: busy ? 0.5 : 1 }} pointerEvents={busy ? 'none' : 'auto'}>
        {MODES.map((m) => (
          <Pressable key={m} testID={`mode-${m}`} accessibilityRole="radio" accessibilityState={{ selected: mode === m }} onPress={() => setMode(m)}
            style={{ flexDirection: row, gap: 10, alignItems: 'center', borderWidth: 1, borderColor: mode === m ? C.accent : C.line, backgroundColor: mode === m ? C.accentSoft : C.card, borderRadius: 14, padding: 12 }}>
            <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: mode === m ? C.accent : C.muted, alignItems: 'center', justifyContent: 'center' }}>{mode === m && <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: C.accent }} />}</View>
            <View style={{ flex: 1, gap: 2 }}><Txt weight="700">{t.modes[m]}</Txt><Small>{t.modeHints[m]}</Small></View>
          </Pressable>
        ))}
      </View>

      <H2>{t.focusTitle}</H2>
      <Row wrap>{FOCUS.map((f) => <Chip key={f} label={t.focus[f]} on={focus.includes(f)} disabled={busy} onPress={() => setFocus((q) => (q.includes(f) ? q.filter((y) => y !== f) : [...q, f]))} />)}</Row>
      {focus.includes('footwork') && <Small>{t.footworkNote}</Small>}

      <H2>{t.levelTitle}</H2>
      <Row wrap>{(['beginner', 'advanced'] as const).map((l) => <Chip key={l} label={t.levels[l]} on={level === l} disabled={busy} onPress={() => setLevel(l)} />)}</Row>

      {!!problem && <Notice tone="error">{problem}</Notice>}
      {busy && !!progress && (
        <View style={{ gap: 6 }} accessibilityLiveRegion="polite">
          <Bar value={progress.sent / Math.max(progress.total, 1)} />
          <View style={{ flexDirection: row, gap: 8 }}>
            <Small style={{ flex: 1 }}>{progress.resumed ? t.uploadResumed : t.uploading}</Small>
            <Small ltr>{`${mb(progress.sent)} / ${mb(progress.total)} MB · ${pct}%`}</Small>
          </View>
        </View>
      )}
      <Small>{t.privacyNote}</Small>
    </Screen>
  );
}
