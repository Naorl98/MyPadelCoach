// The highlight reel editor ("סרטון התדמית שלי"): choose the source videos, let the app cut a first version,
// watch the exact draft, change its excerpts, and publish it to the profile after confirming the right to share.
// The server renders; leaving this screen changes nothing, and coming back shows where the render stands.
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import { REEL } from '@/legacy/shared/reel';
import { errorText, fill, useApp } from '../../../lib/app';
import { STEP, editProblem, fromOffer, isUncertain, moveSeg, offers, stamp, totalSeconds, trimSeg, type Offer } from '../../../lib/reelEdit';
import { LOCAL } from '../../../lib/strings';
import { Cancelled, REEL_MAX_BYTES, cancel, canceller, pickVideo, uploadReelSource, validateVideo, type Canceller } from '../../../lib/videoUpload';
import { Btn, C, Card, Chip, H2, IconBtn, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { confirm } from '../../../ui/market';
import { Tag } from '../../../ui/profileParts';
import { ReelPlayer } from '../../../ui/reel';
import { reelsApi, type MyReel, type ReelSeg, type ReelVideo } from '@/features/reels';
import { config } from '@/core/config';
import { Unavailable } from '../../../ui/Unavailable';

const step = { width: 36, height: 36, borderRadius: 18, borderWidth: 1, borderColor: C.line, backgroundColor: C.card, alignItems: 'center' as const, justifyContent: 'center' as const };

/** The highlight reel editor. While reels are switched off (config.features.reels) the address shows "not available". */
export default function ReelRoute() {
  return config.features.reels ? <ReelEditor /> : <Unavailable />;
}

function ReelEditor() {
  const { t, x, locale } = useApp();
  const r = x.reel;
  const loc = LOCAL[locale].reel;
  const { row } = useDir();
  const [reel, setReel] = useState<MyReel | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  // the edit on screen; `dirty`: it differs from what the server holds
  const [segs, setSegs] = useState<ReelSeg[] | null>(null);
  const [mute, setMute] = useState(false);
  const [dirty, setDirtyState] = useState(false);
  const dirtyRef = useRef(false);
  const loaded = useRef(false);
  const [editing, setEditing] = useState(false);
  const [picker, setPicker] = useState<number | 'add' | null>(null);
  const [videos, setVideos] = useState<ReelVideo[] | null>(null);
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const [up, setUp] = useState<number | null>(null);
  const upCancel = useRef<Canceller | null>(null);
  const [rights, setRights] = useState(false);

  const setDirty = (v: boolean) => { dirtyRef.current = v; setDirtyState(v); };
  /** An answer of the server. Changes the member has not sent yet stay on screen unless `force`. */
  const take = useCallback((next: MyReel | null, force = false) => {
    setReel(next);
    if (force || !dirtyRef.current) {
      setSegs(next?.segments ?? next?.draft?.segments ?? null);
      setMute(next?.mute ?? false);
      dirtyRef.current = false; setDirtyState(false);
    }
  }, []);
  const load = useCallback(async () => {
    try { take((await reelsApi.reel()).reel); loaded.current = true; } catch (e) { if (!loaded.current) setErr(errorText(e, t, r.errors)); }
  }, [take, t, r.errors]);

  const status = reel?.status ?? 'empty';
  const working = status === 'queued' || status === 'rendering';
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  // while a render is on its way the screen asks every four seconds; never when it is not in front
  useFocusEffect(useCallback(() => {
    if (!working) return;
    const id = setInterval(() => void load(), 4000);
    return () => clearInterval(id);
  }, [working, load]));
  useEffect(() => () => { if (upCancel.current) cancel(upCancel.current); }, []);
  const token = reel?.draft?.token;
  useEffect(() => { setRights(false); }, [token]);

  const run = async (key: string, f: () => Promise<{ reel: MyReel }>, force = true) => {
    setBusy(key); setErr(null);
    try { take((await f()).reel, force); return true; } catch (e) { setErr(errorText(e, t, r.errors)); return false; } finally { setBusy(null); }
  };

  if (reel === undefined) return <Screen tabs title={r.title}>{err ? <><Notice tone="error">{loc.loadFailed}</Notice><Btn label={t.retry} onPress={() => { setErr(null); void load(); }} /></> : <Loading label={t.loading} />}</Screen>;

  const limits = reel?.limits ?? REEL;
  const sources = reel?.sources ?? [];
  const ready = sources.filter((s) => s.status === 'ready');
  const unfinished = sources.some((s) => s.status === 'uploading');
  const draft = reel?.draft ?? null;
  const published = reel?.published ?? null;
  const titleOf = (id: string) => sources.find((s) => s.id === id)?.title ?? '';
  const problem = segs ? editProblem(segs, sources) : null;
  const canPublish = status === 'ready' && !!draft && !draft.stale && !draft.published && !dirty;
  const locked = working || busy !== null;

  const change = (next: ReelSeg[]) => { setSegs(next); setDirty(true); };

  // ---- sources ----
  const openVideos = async () => {
    setPicking((v) => !v); setChosen([]);
    if (videos === null) { try { setVideos((await reelsApi.reelVideos()).videos); } catch (e) { setErr(errorText(e, t, r.errors)); } }
  };
  const addChosen = async () => { if (await run('add', () => reelsApi.reelAddVideos(chosen), false)) { setPicking(false); setChosen([]); } };
  const removeSource = async (id: string) => {
    if (!(await run(`rm-${id}`, () => reelsApi.reelRemoveSource(id), false))) return;
    // excerpts cut from it leave the edit on screen too, as they did on the server
    if (segs?.some((g) => g.sourceId === id)) {
      const left = segs.filter((g) => g.sourceId !== id);
      if (left.length) change(left); else { setSegs(null); setDirty(false); setEditing(false); }
    }
  };
  const upload = async () => {
    setErr(null);
    let v;
    try { v = await pickVideo('library'); } catch { setErr(r.errors.unsupported_type); return; }
    if (!v) return;
    const bad = validateVideo(v, REEL_MAX_BYTES);
    if (bad) { setErr(bad === 'size' ? r.errors.file_too_large : r.errors.unsupported_type); return; }
    const c = canceller();
    upCancel.current = c; setUp(0);
    try { await uploadReelSource(v, { cancel: c, onProgress: (sent, total) => setUp(Math.min(100, Math.round((sent / total) * 100))) }); }
    catch (e) { if (!(e instanceof Cancelled)) setErr(errorText(e, t, r.errors)); }
    finally { upCancel.current = null; setUp(null); await load(); }
  };

  // ---- the edit ----
  const auto = async () => {
    if (segs?.length && !(await confirm(r.autoAgain, r.autoAgainConfirm, r.autoAgain, t.cancel))) return;
    if (await run('auto', () => reelsApi.reelRender({ auto: true }))) { setEditing(false); setPicker(null); }
  };
  const regenerate = async () => {
    if (!segs) return;
    if (await run('render', () => reelsApi.reelRender({ segments: segs.map((g) => ({ sourceId: g.sourceId, start: g.start, end: g.end })), mute }))) setPicker(null);
  };
  const choose = (o: Offer) => {
    if (!segs || picker === null) return;
    change(picker === 'add' ? [...segs, fromOffer(o)] : segs.map((g, i) => (i === picker ? fromOffer(o) : g)));
    setPicker(null);
  };
  const publish = async () => { if (draft && rights) await run('publish', () => reelsApi.reelPublish(draft.token)); };
  const unpublish = async () => { if (await confirm(r.unpublish, r.unpublishConfirm, r.unpublish, t.cancel, true)) await run('unpublish', () => reelsApi.reelUnpublish(), false); };
  const discard = async () => { if (await confirm(r.discard, r.discardConfirm, r.discard, t.cancel, true)) { if (await run('discard', () => reelsApi.reelDiscardDraft())) { setEditing(false); setPicker(null); setVideos(null); } } };

  const range = (g: Pick<ReelSeg, 'start' | 'end'>) => <Txt ltr weight="700" tone="accent">{`${stamp(g.start)}–${stamp(g.end)}`}</Txt>;
  const unsure = <Tag icon="help-circle-outline">{r.uncertain}</Tag>;
  const edge = (i: number, g: ReelSeg, key: 'start' | 'end') => {
    const duration = sources.find((s) => s.id === g.sourceId)?.duration ?? null;
    const label = key === 'start' ? r.start : r.end;
    const btn = (by: number) => {
      const next = trimSeg(g, key, by, limits, duration);
      const off = next === g || locked;
      return (
        <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${by < 0 ? r.earlier : r.later}`} accessibilityState={{ disabled: off }} disabled={off} hitSlop={6}
          onPress={() => change((segs ?? []).map((v, n) => (n === i ? next : v)))} style={[step, off && { opacity: 0.35 }]}>
          <Txt weight="800">{by < 0 ? '−' : '+'}</Txt>
        </Pressable>
      );
    };
    return (
      <View style={{ gap: 4, alignItems: 'center' }}>
        <Small>{label}</Small>
        {/* fixed direction: minus on the left, plus on the right, like the time itself */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {btn(-STEP)}
          <Txt ltr num weight="800" style={{ minWidth: 54, textAlign: 'center' }}>{stamp(g[key])}</Txt>
          {btn(STEP)}
        </View>
      </View>
    );
  };
  const offerList = () => {
    const list = offers(sources, segs ?? []);
    return (
      <View style={{ gap: 0, backgroundColor: C.sunken, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 }}>
        <Row><Txt weight="700" style={{ flex: 1 }}>{r.choose}</Txt><IconBtn name="close" label={t.cancel} onPress={() => setPicker(null)} /></Row>
        {list.length === 0 ? <Small style={{ paddingBottom: 8 }}>{r.noCands}</Small> : list.map((o) => (
          <Pressable key={`${o.sourceId}-${o.cand.start}`} accessibilityRole="button" onPress={() => choose(o)} style={({ pressed }) => [{ flexDirection: row, alignItems: 'center', gap: 8, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line }, pressed && { opacity: 0.6 }]}>
            {range(o.cand)}
            <Small numberOfLines={1} style={{ flex: 1 }}>{o.title}</Small>
            {o.cand.uncertain && unsure}
          </Pressable>
        ))}
      </View>
    );
  };

  return (
    <Screen tabs title={r.title} refreshing={refreshing} onRefresh={() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }}>
      <Small>{r.lede}</Small>
      {!!err && <Notice tone="error">{err}</Notice>}

      {/* what is on the profile now stays visible, whatever happens to the draft */}
      {!!published && !draft?.published && (
        <Card testID="reel-published">
          <Row><Tag icon="checkmark-circle">{r.published}</Tag></Row>
          <ReelPlayer id={published.token} videoUrl={published.videoUrl} posterUrl={published.posterUrl} duration={published.duration} label={r.play} width={170} />
          <Small>{r.replaceHint}</Small>
          <Btn small kind="danger" label={r.unpublish} busy={busy === 'unpublish'} disabled={busy !== null} onPress={() => void unpublish()} />
        </Card>
      )}

      {working && (
        <Card testID="reel-working">
          <Row gap={10}><ActivityIndicator color={C.accent} /><Txt weight="700" style={{ flex: 1 }}>{r.status[status]}</Txt></Row>
          <Small>{r.working}</Small>
        </Card>
      )}
      {status === 'failed' && (
        <Card testID="reel-failed">
          <Notice tone="error">{`${r.status.failed}. ${r.errors[reel?.statusDetail ?? ''] ?? r.errors.render_failed}`}</Notice>
          {(!!draft || !!published) && <Small>{r.failedKeep}</Small>}
          <Btn kind="primary" icon="refresh" label={r.retry} busy={busy === 'retry'} disabled={busy !== null} onPress={() => void run('retry', () => reelsApi.reelRetry(), false)} />
        </Card>
      )}

      {!!draft && (
        <Card testID="reel-draft">
          <Row><H2 style={{ flex: 1 }}>{r.draft}</H2>{draft.published && <Tag icon="checkmark-circle">{r.published}</Tag>}</Row>
          {dirty ? <Notice tone="warn">{r.unsaved}</Notice> : draft.stale ? <Notice tone="warn">{r.stale}</Notice> : <Small>{draft.published ? r.thisIsPublished : r.draftHint}</Small>}
          <ReelPlayer id={draft.token} videoUrl={draft.videoUrl} posterUrl={draft.posterUrl} duration={draft.duration} label={r.play} />
          <Txt weight="700">{r.excerpts}</Txt>
          <View>
            {draft.segments.map((g, i) => (
              <View key={i} style={{ flexDirection: row, alignItems: 'center', gap: 8, paddingVertical: 7, borderTopWidth: i ? 1 : 0, borderTopColor: C.line }}>
                <Small style={{ minWidth: 18 }}>{i + 1}</Small>
                {range(g)}
                <Small numberOfLines={1} style={{ flex: 1 }}>{titleOf(g.sourceId)}</Small>
                {isUncertain(g, sources) && unsure}
              </View>
            ))}
          </View>
          {draft.segments.some((g) => isUncertain(g, sources)) && <Small>{r.uncertainHint}</Small>}
          {draft.published && <Btn small kind="danger" label={r.unpublish} busy={busy === 'unpublish'} disabled={busy !== null} onPress={() => void unpublish()} />}
          {canPublish && (
            <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 12 }}>
              <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: rights }} onPress={() => setRights((v) => !v)} hitSlop={4} style={{ flexDirection: row, alignItems: 'center', gap: 10, minHeight: 44 }} testID="reel-rights">
                <Ionicons name={rights ? 'checkbox' : 'square-outline'} size={26} color={rights ? C.accent : C.muted} />
                <Txt style={{ flex: 1 }}>{r.rights}</Txt>
              </Pressable>
              <Small>{r.publishHint}</Small>
              <Btn kind="primary" icon="cloud-upload-outline" label={r.publish} disabled={!rights || busy !== null} busy={busy === 'publish'} testID="reel-publish" onPress={() => void publish()} />
            </View>
          )}
        </Card>
      )}

      {!!segs && (
        <Card testID="reel-edit">
          <Btn icon={editing ? 'chevron-up' : 'cut-outline'} label={editing ? loc.closeEdit : loc.editExcerpts} onPress={() => { setEditing((v) => !v); setPicker(null); }} />
          {editing && (
            <>
              {segs.map((g, i) => (
                <View key={`${g.sourceId}-${i}`} style={{ gap: 8, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.line }}>
                  <Row wrap>
                    <Txt weight="700">{fill(r.excerptN, { n: i + 1 })}</Txt>
                    {range(g)}
                    <Small>{fill(r.seconds, { n: +(g.end - g.start).toFixed(1) })}</Small>
                    {isUncertain(g, sources) && unsure}
                  </Row>
                  <Small numberOfLines={1}>{fill(r.from, { title: titleOf(g.sourceId) })}</Small>
                  <View style={{ flexDirection: row, justifyContent: 'space-around', gap: 10 }}>{edge(i, g, 'start')}{edge(i, g, 'end')}</View>
                  <Row wrap gap={4}>
                    <IconBtn name="arrow-up" label={r.up} color={i === 0 || locked ? C.line : C.ink} onPress={i === 0 || locked ? undefined : () => change(moveSeg(segs, i, -1))} />
                    <IconBtn name="arrow-down" label={r.down} color={i === segs.length - 1 || locked ? C.line : C.ink} onPress={i === segs.length - 1 || locked ? undefined : () => change(moveSeg(segs, i, 1))} />
                    <Btn small label={r.replace} disabled={locked} onPress={() => setPicker(picker === i ? null : i)} />
                    <Btn small kind="ghost" icon="trash-outline" label={r.remove} disabled={locked} onPress={() => { change(segs.filter((_, n) => n !== i)); setPicker(null); }} />
                  </Row>
                  {picker === i && offerList()}
                </View>
              ))}
              <Btn small icon="add" label={r.addExcerpt} disabled={locked || segs.length >= limits.maxSegments} onPress={() => setPicker(picker === 'add' ? null : 'add')} />
              {picker === 'add' && offerList()}
              <Row wrap>
                <Chip label={r.sound} on={!mute} disabled={locked} onPress={() => { if (mute) { setMute(false); setDirty(true); } }} />
                <Chip label={r.mute} on={mute} disabled={locked} onPress={() => { if (!mute) { setMute(true); setDirty(true); } }} />
              </Row>
              <Small tone={problem === 'reel_too_long' ? 'danger' : 'muted'}>{fill(r.total, { n: totalSeconds(segs) })}</Small>
              {!!problem && <Notice tone="error">{r.errors[problem] ?? t.errors.generic}</Notice>}
              <Btn kind="primary" icon="refresh" label={r.regenerate} busy={busy === 'render'} disabled={locked || !!problem || unfinished} testID="reel-regenerate" onPress={() => void regenerate()} />
              <Btn small kind="ghost" label={r.autoAgain} disabled={locked || !ready.length || unfinished} onPress={() => void auto()} />
            </>
          )}
        </Card>
      )}

      <Card testID="reel-sources">
        <H2>{r.sources}</H2>
        <Small>{fill(r.sourcesHint, { n: limits.maxSources })}</Small>
        {sources.length === 0 && <Small>{r.noSources}</Small>}
        {sources.map((s) => (
          <View key={s.id} style={{ flexDirection: row, alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}>
            <Ionicons name={s.kind === 'video' ? 'analytics-outline' : 'film-outline'} size={20} color={C.muted} />
            <View style={{ flex: 1, gap: 2 }}>
              <Txt weight="600" numberOfLines={1}>{s.title}</Txt>
              <Small tone={s.status === 'uploading' && up === null ? 'warn' : 'muted'}>
                {s.status === 'uploading' ? (up === null ? loc.uploadIncomplete : fill(r.uploading, { pct: up })) : [s.kind === 'video' ? r.analysed : r.uploaded, s.duration ? stamp(Math.round(s.duration)) : ''].filter(Boolean).join(' · ')}
              </Small>
              {s.kind === 'video' && s.identified === false && <Small>{r.notIdentified}</Small>}
            </View>
            {!(s.status === 'uploading' && up !== null) && <Btn small kind="ghost" label={r.remove} disabled={locked} busy={busy === `rm-${s.id}`} onPress={() => void removeSource(s.id)} />}
          </View>
        ))}
        {up !== null && (
          <View style={{ gap: 8 }}>
            <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: up }} style={{ height: 8, borderRadius: 4, backgroundColor: C.sunken, overflow: 'hidden' }} testID="reel-upload-progress">
              <View style={{ width: `${up}%`, height: 8, backgroundColor: C.accent }} />
            </View>
            <Row><Txt style={{ flex: 1 }}>{fill(r.uploading, { pct: up })}</Txt><Btn small label={r.cancelUpload} onPress={() => { if (upCancel.current) cancel(upCancel.current); }} /></Row>
          </View>
        )}
        {up === null && sources.length < limits.maxSources && (
          <Row wrap>
            <Btn small icon="analytics-outline" label={r.pickAnalysed} disabled={locked} onPress={() => void openVideos()} testID="reel-pick-analysed" />
            <Btn small icon="cloud-upload-outline" label={r.upload} disabled={locked} onPress={() => void upload()} testID="reel-upload" />
          </Row>
        )}
        {picking && up === null && (
          <View style={{ backgroundColor: C.sunken, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 6 }}>
            {videos === null ? <Loading label={t.loading} /> : videos.length === 0 ? <Small style={{ paddingVertical: 8 }}>{r.noVideos}</Small> : videos.map((v) => {
              const have = sources.some((s) => s.videoId === v.id);
              const on = chosen.includes(v.id);
              const full = !on && sources.length + chosen.length >= limits.maxSources;
              return (
                <Pressable key={v.id} accessibilityRole="checkbox" accessibilityState={{ checked: have || on, disabled: have || full }} disabled={have || full}
                  onPress={() => setChosen((old) => (on ? old.filter((id) => id !== v.id) : [...old, v.id]))} style={{ flexDirection: row, alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line, opacity: have || full ? 0.5 : 1 }}>
                  <Ionicons name={have || on ? 'checkbox' : 'square-outline'} size={24} color={have || on ? C.accent : C.muted} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="600" numberOfLines={1}>{v.title}</Txt>
                    <Small>{[v.duration ? stamp(Math.round(v.duration)) : '', have ? r.added : ''].filter(Boolean).join(' · ')}</Small>
                  </View>
                </Pressable>
              );
            })}
            {!!videos?.length && <Btn small kind="primary" label={chosen.length ? `${r.add} (${chosen.length})` : r.add} disabled={!chosen.length || busy !== null} busy={busy === 'add'} style={{ marginVertical: 8 }} onPress={() => void addChosen()} />}
          </View>
        )}
      </Card>

      {!segs && !working && (
        <>
          <Btn kind="primary" icon="sparkles-outline" label={r.auto} busy={busy === 'auto'} disabled={!ready.length || unfinished || up !== null || busy !== null} testID="reel-auto" onPress={() => void auto()} />
          <Small>{unfinished && up === null ? loc.uploadIncomplete : r.autoHint}</Small>
        </>
      )}
      {!!reel && (!!draft || sources.length > 0 || status !== 'empty') && up === null && (
        <Btn kind="danger" icon="trash-outline" label={r.discard} busy={busy === 'discard'} disabled={busy !== null} testID="reel-discard" onPress={() => void discard()} />
      )}
    </Screen>
  );
}
