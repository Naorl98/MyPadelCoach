// My Coach: upload a match video, and the history of analyses with where each one stands.
import { useCallback, useRef, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import type { VideoListItem } from '../../../../../web/src/client/api';
import { ApiError, api, fill, useApp } from '../../../lib/app';
import { Btn, C, Chip, Empty, H1, H2, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { TopBar } from '../../../ui/TopBar';
import { clock, Pill, stateTone, videoState, type Group } from '../../../ui/coachParts';

const BUSY = ['uploaded', 'processing', 'analyzing'];

export default function Coach() {
  const { t, x, locale, who } = useApp();
  const co = x.coach;
  const { row } = useDir();
  const [videos, setVideos] = useState<VideoListItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<'all' | Group>('all');
  const errs = useRef(t.errors);
  errs.current = t.errors;

  const load = useCallback(async (): Promise<VideoListItem[] | null> => {
    try { const r = await api.listVideos(); setVideos(r.videos); setErr(null); return r.videos; }
    catch (e) { setErr(e instanceof ApiError && e.status === 0 ? errs.current.network : errs.current.generic); return null; }
  }, []);
  // poll only while this tab is on screen: often while something is in flight, rarely otherwise
  useFocusEffect(useCallback(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      const list = await load();
      if (!alive) return;
      timer = setTimeout(() => void tick(), !list || list.some((v) => BUSY.includes(v.status)) ? 6000 : 45000);
    };
    void tick();
    return () => { alive = false; if (timer) clearTimeout(timer); };
  }, [load]));

  const items = (videos ?? []).map((v) => ({ v, ...videoState(v, x) }));
  const counts = { active: items.filter((i) => i.group === 'active').length, input: items.filter((i) => i.group === 'input').length, done: items.filter((i) => i.group === 'done').length };
  const shown = items.filter((i) => filter === 'all' || i.group === filter);
  const level = who.state === 'verified' ? who.level : null;
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      <TopBar />
      <Screen tabs refreshing={busy} onRefresh={() => { setBusy(true); void load().finally(() => setBusy(false)); }}>
        <H1>{co.title}</H1>
        <Txt tone="muted">{co.lede}</Txt>
        <Btn testID="coach-upload" kind="primary" icon="cloud-upload-outline" label={co.upload} onPress={() => router.push('/coach/new')} />

        <View style={{ flexDirection: row, alignItems: 'center', gap: 12, paddingVertical: 14, borderTopWidth: 1, borderBottomWidth: 1, borderColor: C.line }}>
          <View style={{ flex: 1, gap: 2 }}>
            <Txt weight="700">{x.level.card}</Txt>
            <Small>{level ? x.level.estimate : x.level.intro}</Small>
          </View>
          {level
            ? <View style={{ alignItems: 'center' }}><Txt size={24} weight="800" tone="accent" ltr num>{level.level.toFixed(1)}</Txt><Small>{(x.level.bands as Record<string, string>)[String(Math.max(1, Math.min(7, Math.floor(level.level))))] ?? ''}</Small></View>
            : <Btn small label={x.level.cta} onPress={() => router.push('/me')} />}
        </View>

        <Row>
          <H2 style={{ flex: 1 }}>{co.historyTitle}</H2>
          <Btn small kind="ghost" icon="people-outline" label={x.share.joinTitle} onPress={() => router.push('/coach/join')} />
        </Row>
        {!!err && <Notice tone="error">{err}</Notice>}
        {!!err && <Btn small label={t.retry} onPress={() => void load()} />}
        {!videos && !err && <Loading label={t.loading} />}
        {videos?.length === 0 && <Empty>{co.empty}</Empty>}
        {!!videos?.length && (
          <Row wrap>
            {(['all', 'input', 'active', 'done'] as const).map((f) => <Chip key={f} label={co.filters[f] + (f !== 'all' && counts[f] > 0 ? ` ${counts[f]}` : '')} on={filter === f} onPress={() => setFilter(f)} />)}
          </Row>
        )}
        {!!videos?.length && shown.length === 0 && <Small>{co.noneInFilter}</Small>}
        {shown.map(({ v, state, hint }) => (
          <Pressable key={v.id} testID={`video-${v.id}`} accessibilityRole="button" onPress={() => router.push(`/coach/${v.id}`)} style={({ pressed }) => [{ gap: 6, paddingBottom: 14, borderBottomWidth: 1, borderBottomColor: C.line }, pressed && { opacity: 0.6 }]}>
            <>
              <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
                <Pill tone={stateTone(state)} label={co.states[state] + (state === 'processing' && v.job_progress ? ` ${Math.round(v.job_progress * 100)}%` : '')} />
                <Small num style={{ flex: 1 }} numberOfLines={1}>{`${t.modes[v.mode]}, ${new Date(v.created_at).toLocaleDateString(locale === 'he' ? 'he-IL' : 'en-GB')}${v.duration ? `, ${clock(v.duration)}` : ''}`}</Small>
              </View>
              {!!hint && <Txt>{hint}</Txt>}
              {v.shared_from !== null && <View style={{ flexDirection: row, alignItems: 'center', gap: 6 }}><Pill label={x.share.sharedBadge} /><Small>{v.shared_from ? fill(x.share.sharedFrom, { name: v.shared_from }) : ''}</Small></View>}
              {v.shared_with > 0 && <View style={{ flexDirection: row, alignItems: 'center', gap: 6 }}><Pill label={x.share.sharedBadge} /><Small>{fill(x.share.sharedWith, { n: v.shared_with })}</Small></View>}
              <Small numberOfLines={1}>{v.title}</Small>
            </>
          </Pressable>
        ))}
      </Screen>
    </View>
  );
}
