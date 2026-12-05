// One analysis: where the processing stands, choosing yourself in the video, then the report with its player.
import { useCallback, useRef, useState } from 'react';
import { ScrollView, useWindowDimensions, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ApiError, fill, useApp } from '../../../lib/app';
import { Btn, Card, H2, IconBtn, Loading, Notice, Screen, Small, Txt } from '../../../ui/kit';
import { confirm } from '../../../ui/market';
import { Bar } from '../../../ui/coachParts';
import { IdentityPicker } from '../../../ui/coachIdentity';
import { ReportView } from '../../../ui/coachReport';
import { SharePanel } from '../../../ui/coachShare';
import { coachApi, type VideoDetail } from '@/features/coach';

export default function VideoPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, x } = useApp();
  const { width } = useWindowDimensions();
  const [d, setD] = useState<VideoDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const errs = useRef(t.errors);
  errs.current = t.errors;

  const load = useCallback(async (): Promise<VideoDetail | null> => {
    try { const r = await coachApi.video(id); setD(r); setErr(null); return r; }
    catch (e) {
      const m = errs.current;
      setErr(e instanceof ApiError && e.status === 404 ? m.notFound : e instanceof ApiError && e.status === 0 ? m.network : m.generic);
      return null;
    }
  }, [id]);
  // poll while this screen is open and something is in flight; stop when the state is settled
  useFocusEffect(useCallback(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const r = await load();
      if (!alive) return;
      const s = r?.video.status;
      const settled = s === 'ready' || s === 'failed' || s === 'needs_identity' || s === 'uploading';
      const pending = !!r && (r.points.some((p) => p.status === 'pending') || (!!r.report && !r.report.current));
      if (!r || !settled || (s === 'ready' && pending)) timer = setTimeout(() => void tick(), r ? 2500 : 6000);
    };
    void tick();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [load]));

  const act = async (f: () => Promise<unknown>) => {
    try { await f(); await load(); } catch (e) { setErr(e instanceof ApiError && e.status === 0 ? t.errors.network : t.errors.generic); }
  };
  const remove = async () => {
    if (!(await confirm(t.delete, t.deleteConfirm, t.delete, t.cancel, true))) return;
    try { await coachApi.remove(id); router.dismissTo('/coach'); } catch { setErr(t.errors.generic); }
  };

  if (!d) return <Screen tabs title={t.reportTitle}>{err ? <Notice tone="error">{err}</Notice> : <Loading label={t.loading} />}</Screen>;
  const { video: v, job } = d;
  const bin = <IconBtn name="trash-outline" label={t.delete} onPress={() => void remove()} />;
  const tail = (
    <View style={{ gap: 14 }}>
      {!!v.shared && <Small>{x.share.copyNote}</Small>}
      {!v.shared && (v.status === 'ready' || v.status === 'analyzing') && <SharePanel videoId={id} />}
    </View>
  );

  if (fixing || v.status === 'needs_identity') return (
    <Screen tabs title={v.title} right={bin} scroll={false}>
      <ScrollView contentContainerStyle={{ paddingVertical: 16, gap: 14 }}>
        {!!err && <View style={{ paddingHorizontal: 16 }}><Notice tone="error">{err}</Notice></View>}
        <IdentityPicker videoId={id} initial={v.identity} width={width} onDone={() => void load().then(() => setFixing(false))} onCancel={fixing ? () => setFixing(false) : undefined} />
      </ScrollView>
    </Screen>
  );
  if (v.status === 'ready' || v.status === 'analyzing') return (
    <Screen tabs title={v.title} right={bin} scroll={false}>
      {!!err && <View style={{ padding: 12 }}><Notice tone="error">{err}</Notice></View>}
      <ReportView detail={d} reload={load} onFixIdentity={() => setFixing(true)} footer={tail} />
    </Screen>
  );

  const stage = job?.status === 'queued' || job?.status === 'dispatched' ? 'queued' : job?.stage ?? 'queued';
  const known = job?.status === 'running' && job.progress > 0;
  const cancelled = v.statusDetail === 'cancelled';
  return (
    <Screen tabs title={v.title} right={bin}>
      {!!err && <Notice tone="error">{err}</Notice>}
      {v.status === 'uploading' ? (
        <Card>
          <H2>{t.uploadIncomplete}</H2>
          <Txt>{t.uploadIncompleteHint}</Txt>
          <Btn kind="primary" label={t.newAnalysis} onPress={() => router.push('/coach/new')} />
        </Card>
      ) : v.status === 'failed' ? (
        <Card testID="video-failed">
          <H2>{cancelled ? t.cancelledTitle : t.failedTitle}</H2>
          {!cancelled && !!v.statusDetail && <Small>{v.statusDetail}</Small>}
          {(cancelled || !job || job.retryable) && <Btn kind="primary" label={t.retry} onPress={() => void act(() => coachApi.retry(id))} />}
        </Card>
      ) : (
        <Card testID="video-processing" accessibilityLiveRegion="polite">
          <H2>{t.processingTitle}</H2>
          <Bar value={known && job ? job.progress : null} />
          <Small>{(known ? (t.stages as Record<string, string>)[stage] ?? stage : job?.status === 'dispatched' ? t.waitingForWorker : t.stages.queued) + (known && job ? ` · ${Math.round(job.progress * 100)}%` : '')}</Small>
          {!!job && job.attempts > 1 && <Small>{fill(t.attempt, { a: job.attempts, m: job.maxAttempts })}</Small>}
          <Small>{t.processingLeave}</Small>
          <Btn small label={t.cancel} onPress={() => void act(() => coachApi.cancel(id))} />
        </Card>
      )}
      {tail}
    </Screen>
  );
}
