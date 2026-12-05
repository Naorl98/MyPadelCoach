// The report of one analysis: the video stays pinned at the top, and every finding, example and point below it
// plays its own interval in that player. What is shown is exactly what the server's report says; a report that
// belongs to an earlier revision is hidden until the recomputed one arrives.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Pressable, ScrollView, useWindowDimensions, View } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';
import type { Finding, Role } from '@/legacy/shared/coach/types';
import { SERVER, client, fill, useApp } from '../lib/app';
import { Btn, C, Card, Chip, H2, Notice, Row, Small, Txt, useDir } from './kit';
import { clock, Pill, type PillTone } from './coachParts';
import { ROLE_COLOR } from './coachIdentity';
import { coachApi, type CalibrationState, type PointRow, type Selection, type VideoDetail } from '@/features/coach';

interface Segment { start: number; end: number; key: string }

/** Interpolated box of a track at time t from the ~1 Hz path (null when not visible within 1.2 s). */
function lerpBox(path: [number, number, number, number, number][], t: number): number[] | null {
  let lo = -1;
  for (let i = 0; i < path.length; i++) { if (path[i][0] <= t) lo = i; else break; }
  const a = path[lo], b = path[lo + 1];
  if (a && b && b[0] - a[0] <= 2.5) {
    const k = (t - a[0]) / (b[0] - a[0]);
    return [1, 2, 3, 4].map((i) => a[i] + (b[i] - a[i]) * k);
  }
  const n = a && t - a[0] <= 1.2 ? a : b && b[0] - t <= 1.2 ? b : null;
  return n ? n.slice(1) : null;
}

const POINT_TONE: Record<PointRow['status'], PillTone> = { pending: 'busy', analyzed: 'good', partial: 'warn', skipped: 'quiet', unconfirmed: 'warn', failed: 'bad' };

// Playback padding around an exchange: it makes the exchange watchable and is never part of its boundaries.
const PAD_BEFORE = 1.5, PAD_AFTER = 1.0;
// the timeline of a clip, on the sunken track: play in the accent, the rest in quiet neutrals
const STATE_COLOR: Record<string, string> = { play: C.accent, uncertain: '#A9ADB3', preparation: '#7FA7C4', ball_collection: '#C9A45C', pause: 'transparent' };

export function ReportView({ detail, reload, onFixIdentity, footer }: { detail: VideoDetail; reload: () => Promise<unknown>; onFixIdentity: () => void; footer?: React.ReactNode }) {
  const { t, locale } = useApp();
  const he = locale === 'he';
  const { row } = useDir();
  const win = useWindowDimensions();
  const { video: v, report, points } = detail;
  const [src, setSrc] = useState<string | null>(null);
  const [srcErr, setSrcErr] = useState(false);
  const [sel, setSel] = useState<Selection | null>(null);
  const [cal, setCal] = useState<CalibrationState | null>(null);
  const [seg, setSeg] = useState<Segment | null>(null);
  const [slow, setSlow] = useState(false);
  const [overlay, setOverlay] = useState(true);
  const [now, setNow] = useState(0);
  const [skipped, setSkipped] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const segRef = useRef<Segment | null>(null);
  segRef.current = seg;

  const player = useVideoPlayer(null, (p) => { p.timeUpdateEventInterval = 0.2; p.loop = false; });
  useEffect(() => {
    let live = true;
    coachApi.mediaUrls(v.id, ['playback.mp4']).then(async (r) => {
      if (!live) return;
      const uri = client.url(r.urls['playback.mp4']);
      setSrc(uri);
      await player.replaceAsync({ uri, headers: client.authHeaders() });
    }).catch(() => { if (live) setSrcErr(true); });
    return () => { live = false; };
  }, [v.id, player]);
  // the court state and the overlay data depend on the saved calibration: reload them with every revision
  useEffect(() => {
    coachApi.selection(v.id).then(setSel).catch(() => setSel(null));
    coachApi.calibration(v.id).then(setCal).catch(() => setCal(null));
  }, [v.id, v.analysisRev]);
  // segment playback: stop at the end of the evidence interval
  useEffect(() => {
    const sub = player.addListener('timeUpdate', (e) => {
      setNow(e.currentTime);
      const s = segRef.current;
      if (s && player.playing && e.currentTime >= s.end) player.pause();
    });
    return () => sub.remove();
  }, [player]);
  useEffect(() => { try { player.playbackRate = slow ? 0.5 : 1; } catch { /* no source yet */ } }, [slow, player, src]);

  const play = useCallback((s: Segment) => {
    setSeg(s);
    try { player.currentTime = s.start; player.playbackRate = slow ? 0.5 : 1; player.play(); } catch { /* the source is still loading: the controls remain */ }
  }, [player, slow]);

  const roleOf = useMemo(() => {
    const m = new Map<number, Role>();
    if (v.identity) for (const r of ['me', 'partner', 'opp1', 'opp2'] as Role[]) for (const id of v.identity[r] ?? []) m.set(id, r);
    return m;
  }, [v.identity]);
  const boxes = overlay && sel
    ? sel.tracks.map((tr) => ({ r: roleOf.get(tr.id), b: lerpBox(tr.path, now) })).filter((q): q is { r: 'me' | 'partner'; b: number[] } => !!q.b && (q.r === 'me' || q.r === 'partner'))
    : [];

  const r = report?.current ? report.data : undefined;
  const pointIdx = new Map(points.map((p) => [p.id, p.idx]));
  const multi = points.length > 1;
  const W = v.width || 16, H = v.height || 9;
  const vh = Math.min((win.width * H) / W, win.height * 0.38);
  const vw = (vh * W) / H, k = vw / W;
  const analyzing = v.status === 'analyzing' || (!!report && !report.current) || points.some((p) => p.status === 'pending');
  const range = (s: number, e: number) => `${clock(s)}–${clock(e)}`;
  const playBtn = (label: string, s: Segment, primary = false) => <Btn key={s.key} small kind={primary || seg?.key === s.key ? 'primary' : 'plain'} icon="play" label={label} onPress={() => play(s)} />;
  const onSite = () => void Linking.openURL(`${SERVER}/#/v/${v.id}`);
  const siteOnly = he ? 'הפעולה הזאת זמינה כרגע באתר, עם אותו חשבון.' : 'For now this is done on the website, with the same account.';
  const openSite = he ? 'פתיחה באתר' : 'Open the website';

  return (
    <View style={{ flex: 1 }}>
      <View style={{ backgroundColor: C.black, alignItems: 'center' }}>
        <View testID="report-player" style={{ width: vw, height: vh, direction: 'ltr' }}>
          <VideoView player={player} style={{ width: vw, height: vh }} contentFit="contain" nativeControls allowsPictureInPicture={false} />
          {boxes.map((q, i) => {
            const bw = (q.b[2] - q.b[0]) * k;
            return (
              <View key={i} pointerEvents="none" style={{ position: 'absolute', left: (q.b[0] + q.b[2]) / 2 * k - bw * 0.6, top: q.b[3] * k - bw * 0.18, width: bw * 1.2, height: bw * 0.36, borderRadius: bw, borderWidth: 2, borderColor: ROLE_COLOR[q.r] }}>
                <Txt size={10.5} weight="800" style={{ position: 'absolute', top: -(q.b[3] - q.b[1]) * k - 6, alignSelf: 'center', color: C.black, backgroundColor: ROLE_COLOR[q.r], paddingHorizontal: 4, borderRadius: 4, overflow: 'hidden' }}>{t.roles[q.r]}</Txt>
              </View>
            );
          })}
        </View>
      </View>
      {srcErr && <View style={{ padding: 12 }}><Notice tone="error">{t.errors.generic}</Notice></View>}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 16, gap: 14, paddingBottom: 24 }}>
        <Row wrap>
          {!!seg && <Btn small kind="primary" icon="refresh" label={`${t.replay} ${range(seg.start, seg.end)}`} onPress={() => play(seg)} />}
          <Chip label={t.slow} on={slow} onPress={() => setSlow((q) => !q)} />
          {!!v.identity && <Chip label={t.overlay} on={overlay} onPress={() => setOverlay((q) => !q)} />}
        </Row>

        {!analyzing && r && (() => {
          // one line that says where this analysis stands: waiting for the member, done, or done with limited evidence
          const waiting = r.needsConfirmation;
          const limited = !waiting && (r.findings.length === 0 || (r.sections ?? []).some((s) => (s.key === 'court' || s.key === 'players' || s.key === 'play') && s.status !== 'ok'));
          const st = waiting ? 'confirm' : limited ? 'partial' : 'complete';
          return <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}><Pill tone={st === 'complete' ? 'good' : 'warn'} label={t.reportState[st]} /><Small style={{ flex: 1 }}>{t.reportStateHint[st]}</Small></View>;
        })()}
        {analyzing && <Notice>{report ? t.outdated : t.analyzingTitle}</Notice>}

        {/* the exchange the member most likely pressed the replay button for, playable at once */}
        {!analyzing && !!r?.featured && (
          <Card>
            <H2>{`${t.clipTimeline.featuredTitle}  ${range(r.featured.start, r.featured.end)}`}</H2>
            {!!r.featured.partial && <Pill tone="warn" label={t.clipTimeline.partial} />}
            <Txt>{r.featured.note}</Txt>
            <Btn testID="play-featured" kind="primary" icon="play" label={t.clipTimeline.playFeatured}
              onPress={() => play({ start: Math.max(0, r.featured!.start - PAD_BEFORE), end: Math.min(v.duration ?? r.featured!.end, r.featured!.end + PAD_AFTER), key: 'featured' })} />
          </Card>
        )}

        {/* the whole clip in order: play, uncertain stretches, pauses */}
        {!analyzing && !!r?.timeline?.length && !!v.duration && (
          <View style={{ gap: 6 }}>
            <Small>{t.clipTimeline.title}</Small>
            <View testID="state-timeline" style={{ height: 26, borderRadius: 8, backgroundColor: C.sunken, overflow: 'hidden', direction: 'ltr' }}>
              {r.timeline.filter((x) => x.state !== 'pause').map((x, i) => {
                const style = { position: 'absolute' as const, top: 0, bottom: 0, left: `${(x.start / v.duration!) * 100}%` as const, width: `${Math.max(0.8, ((x.end - x.start) / v.duration!) * 100)}%` as const, backgroundColor: STATE_COLOR[x.state] };
                return x.state === 'play' || x.state === 'uncertain'
                  ? <Pressable key={i} accessibilityRole="button" accessibilityLabel={`${t.clipTimeline.states[x.state]} ${range(x.start, x.end)}`} style={style}
                    onPress={() => play({ start: Math.max(0, x.start - PAD_BEFORE), end: Math.min(v.duration!, x.end + PAD_AFTER), key: `tl-${i}` })} />
                  : <View key={i} style={style} />;
              })}
              <View pointerEvents="none" style={{ position: 'absolute', top: 0, bottom: 0, width: 2, left: `${Math.min(100, (now / v.duration) * 100)}%`, backgroundColor: C.ink }} />
            </View>
            <Row wrap>
              {(['play', 'uncertain', 'preparation', 'ball_collection'] as const).filter((q) => r.timeline!.some((x) => x.state === q)).map((q) => (
                <View key={q} style={{ flexDirection: row, alignItems: 'center', gap: 5 }}><View style={{ width: 10, height: 10, borderRadius: 3, backgroundColor: STATE_COLOR[q] }} /><Small>{t.clipTimeline.states[q]}</Small></View>
              ))}
            </Row>
          </View>
        )}

        {!analyzing && r && !v.identity && !skipped && (
          <Card>
            <H2>{t.personalTitle}</H2>
            <Txt>{t.personalBody}</Txt>
            <Row><Btn kind="primary" label={t.personalCta} onPress={onFixIdentity} /><Btn label={t.personalSkip} onPress={() => setSkipped(true)} /></Row>
          </Card>
        )}

        {!analyzing && points.some((p) => p.source === 'auto' && p.status === 'unconfirmed') && (
          <Card>
            {/* with the exchange detector an uncertain stretch is an option to review, not a task */}
            {r?.timeline
              ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: reviewOpen }} onPress={() => setReviewOpen((q) => !q)}><Txt weight="700">{`${reviewOpen ? '▾' : '▸'} ${t.clipTimeline.optionalReview}`}</Txt></Pressable>
              : <H2>{t.confirmTitle}</H2>}
            {(!r?.timeline || reviewOpen) && (
              <>
                <Txt>{r?.timeline ? t.clipTimeline.optionalReviewBody : t.confirmBody}</Txt>
                <ProposalReview key={points.map((p) => `${p.id}:${p.start_s}:${p.end_s}:${p.status}`).join('|')} videoId={v.id} points={points} activeKey={seg?.key ?? null} onPlay={play} onSaved={reload} />
                <Small>{`${t.review.adjust}: ${siteOnly}`}</Small>
              </>
            )}
          </Card>
        )}

        {cal && (() => {
          const steady = cal.segments.filter((s) => s.static);
          const open = steady.some((s) => !s.source);
          const anyCal = cal.segments.some((s) => s.source);
          if (!steady.length) return anyCal ? null : <Card><H2>{t.court.failedTitle}</H2><Txt>{t.court.moving}</Txt></Card>;
          if (!open) return null;
          return (
            <Card>
              <H2>{t.court.failedTitle}</H2>
              <Txt>{t.court.failedBody}</Txt>
              {cal.segments.some((s) => !s.static) && <Small>{t.court.movingPartial}</Small>}
              <Small>{`${t.court.cta}: ${siteOnly}`}</Small>
              <Btn icon="open-outline" label={openSite} onPress={onSite} />
            </Card>
          );
        })()}

        {r && (
          <>
            {r.summary.filter((s) => s !== r.featured?.note).map((s, i) => <Txt key={i} size={17}>{s}</Txt>)}

            {multi && r.priorities.length > 0 && (
              <View style={{ gap: 10 }}>
                <H2>{t.priorities}</H2>
                {r.priorities.map((p) => (
                  <Card key={p.type}>
                    <Txt weight="700" size={17}><Txt weight="800" tone="accent" size={17}>{`${p.rank}. `}</Txt>{p.title}</Txt>
                    <Small>{p.why}</Small>
                    <Txt><Txt weight="700">{`${t.tryNext}: `}</Txt>{p.action}</Txt>
                    {!!p.drill && <Txt><Txt weight="700">{`${t.drill}: `}</Txt>{p.drill}</Txt>}
                    <Row wrap>{p.examples.map((e, i) => playBtn(`${fill(t.point, { n: (pointIdx.get(e.pointId) ?? 0) + 1 })} ${clock(e.start)}`, { start: e.start, end: e.end, key: `prio-${p.type}-${i}` }))}</Row>
                  </Card>
                ))}
              </View>
            )}

            {/* personal report: what worked first, then what to improve; a general report keeps one list */}
            {(r.general ? [['all', t.findings] as const] : [['positive', t.clipTimeline.strengths] as const, ['adjustment', t.clipTimeline.improvements] as const, ['context', t.findings] as const]).map(([kind, title]) => {
              const fs = kind === 'all' ? r.findings : r.findings.filter((f) => f.kind === kind);
              return fs.length > 0 && (
                <View key={kind} style={{ gap: 10 }}>
                  <H2>{title}</H2>
                  {fs.map((f) => <FindingCard key={f.id} f={f} active={seg?.key === f.id} pointLabel={multi && f.pointId ? fill(t.point, { n: (pointIdx.get(f.pointId) ?? 0) + 1 }) : null} onPlay={play} />)}
                </View>
              );
            })}

            {multi && r.patterns.length > 0 && (
              <View style={{ gap: 10 }}>
                <H2>{t.patterns}</H2>
                {r.patterns.map((p) => (
                  <Card key={p.type}>
                    <Txt weight="700" size={17}>{p.title}</Txt>
                    <Small>{fill(t.inPoints, { k: p.occurrences, n: p.eligible })}</Small>
                    <Row wrap>
                      {p.examples.map((e, i) => playBtn(`${t.example} ${clock(e.start)}`, { start: e.start, end: e.end, key: `pat-${p.type}-${i}` }))}
                      {!!p.contrast && playBtn(p.contrast.note, { start: p.contrast.start, end: p.contrast.end, key: `con-${p.type}` })}
                    </Row>
                  </Card>
                ))}
              </View>
            )}

            {!!r.sections?.length && (
              <Card>
                <H2>{t.measuredTitle}</H2>
                {r.sections.map((s) => (
                  <View key={s.key} style={{ gap: 4 }}>
                    <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}><Txt weight="700" style={{ flex: 1 }}>{s.title}</Txt><Pill tone={s.status === 'ok' ? 'good' : s.status === 'partial' ? 'warn' : 'bad'} label={t.sectionStatus[s.status]} /></View>
                    {s.lines.map((l, i) => <Small key={i}>{l}</Small>)}
                  </View>
                ))}
              </Card>
            )}

            <Card>
              <H2>{t.coverage}</H2>
              <Small>{fill(t.coverageLine, { a: r.coverage.points.analyzed, p: r.coverage.points.partial, s: r.coverage.points.skipped, f: r.coverage.points.failed })}</Small>
              <Small ltr>{`${clock(r.coverage.analyzedSeconds + r.coverage.partialSeconds)} / ${clock(r.coverage.totalSeconds)}`}</Small>
              {r.limitations.length > 0 && <Txt weight="700">{t.limitations}</Txt>}
              {r.limitations.map((l, i) => <Small key={i}>{`• ${l}`}</Small>)}
              {r.engine.llm && <Small>{t.aiPolished}</Small>}
            </Card>
          </>
        )}

        <Card>
          <H2>{t.points}</H2>
          {points.map((p) => (
            <View key={p.id} style={{ gap: 4 }}>
              <View style={{ flexDirection: row, alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {playBtn(fill(t.point, { n: p.idx + 1 }), { start: p.start_s, end: p.end_s, key: p.id })}
                <Small ltr style={{ flex: 1 }}>{range(p.start_s, p.end_s)}</Small>
                <Pill tone={POINT_TONE[p.status]} label={t.pointStatus[p.status]} />
                <Btn small kind="ghost" label={t.rerun} onPress={() => void coachApi.rerunPoint(v.id, p.id).then(reload).catch(() => undefined)} />
              </View>
              {!!p.status_detail && <Small>{p.status_detail}</Small>}
            </View>
          ))}
          {!r?.timeline && points.some((p) => p.source === 'auto' && p.status === 'unconfirmed') && <Small>{t.proposed}</Small>}
          <Small>{`${t.editPoints}: ${siteOnly}`}</Small>
          <Btn small icon="open-outline" label={openSite} onPress={onSite} />
        </Card>
        <Btn testID="report-identity" label={v.identity ? t.changeIdentity : t.personalCta} onPress={onFixIdentity} />
        {!!cal?.manual.length && <Small>{t.court.manualNote}</Small>}
        {footer}
      </ScrollView>
    </View>
  );
}

function FindingCard({ f, active, pointLabel, onPlay }: { f: Finding; active: boolean; pointLabel: string | null; onPlay: (s: Segment) => void }) {
  const { t } = useApp();
  const { row } = useDir();
  const [more, setMore] = useState(false);
  const hasMore = !!f.alternative || f.missingEvidence.length > 0;
  return (
    <Card testID={`finding-${f.id}`} style={active ? { borderColor: C.accent } : undefined}>
      <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
        <Pill tone={f.kind === 'positive' ? 'good' : f.kind === 'context' ? 'quiet' : 'warn'} label={f.kind === 'positive' ? t.positive : f.kind === 'context' ? t.observation : t.adjustment} />
        {!!pointLabel && <Small>{pointLabel}</Small>}
        <View style={{ flex: 1 }} />
        <Small>{t.confidence[f.confidence]}</Small>
      </View>
      <Txt weight="700" size={17}>{f.title}</Txt>
      <Btn testID={`finding-watch-${f.id}`} kind="primary" icon="play" label={`${t.watch} ${clock(f.evidence.start)}–${clock(f.evidence.end)}`} onPress={() => onPlay({ ...f.evidence, key: f.id })} />
      {f.moments.length > 0 && <Txt weight="700">{t.whatWeSaw}</Txt>}
      {f.moments.map((m, i) => (
        <Pressable key={i} accessibilityRole="button" onPress={() => onPlay({ start: Math.max(0, m.t - 1), end: Math.min(f.evidence.end > m.t ? f.evidence.end : m.t + 5, m.t + 8), key: f.id })} style={{ flexDirection: row, gap: 8, alignItems: 'flex-start' }}>
          <Txt ltr num weight="700" tone="accent" size={14.5}>{clock(m.t)}</Txt>
          <Txt size={14.5} style={{ flex: 1 }}>{m.text}</Txt>
        </Pressable>
      ))}
      <Txt><Txt weight="700">{`${t.meaning}: `}</Txt>{f.interpretation}</Txt>
      <Txt>{f.kind !== 'context' && <Txt weight="700">{`${t.tryNext}: `}</Txt>}{f.action}</Txt>
      {!!f.drill && <Txt><Txt weight="700">{`${t.drill}: `}</Txt>{f.drill}</Txt>}
      {hasMore && <Btn small kind="ghost" icon={more ? 'chevron-up' : 'chevron-down'} label={t.otherExplanation} onPress={() => setMore((q) => !q)} />}
      {hasMore && more && (
        <View style={{ gap: 4 }}>
          {!!f.alternative && <Txt size={14.5}>{f.alternative}</Txt>}
          {f.missingEvidence.length > 0 && <Small style={{ fontWeight: '700' }}>{t.missing}</Small>}
          {f.missingEvidence.map((m, i) => <Small key={i}>{`• ${m}`}</Small>)}
        </View>
      )}
    </Card>
  );
}

type Decision = 'accept' | 'discard' | null;

/**
 * Review of automatic proposals. Nothing is sent until "save": accepted intervals are confirmed, discarded ones
 * are removed, undecided ones stay proposals and stay unanalysed. Adjusting the boundaries is done on the website.
 */
function ProposalReview({ videoId, points, activeKey, onPlay, onSaved }: { videoId: string; points: PointRow[]; activeKey: string | null; onPlay: (s: Segment) => void; onSaved: () => unknown }) {
  const { t } = useApp();
  const { row } = useDir();
  const [rows, setRows] = useState(() => points.map((p) => ({ id: p.id, start: p.start_s, end: p.end_s, proposal: p.source === 'auto' && p.status === 'unconfirmed', decision: null as Decision })));
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (id: string, decision: Decision) => { setErr(null); setRows((q) => q.map((p) => (p.id === id ? { ...p, decision } : p))); };
  const kept = rows.filter((p) => p.decision !== 'discard').sort((a, b) => a.start - b.start);
  const decided = rows.filter((p) => p.proposal && p.decision).length;
  const save = async () => {
    if (!kept.length) return setErr(t.review.keepOne);
    setSaving(true);
    try {
      await coachApi.setPoints(videoId, kept.map((p) => ({ id: p.id, start: p.start, end: p.end, ...(p.proposal && p.decision === 'accept' ? { confirmed: true } : {}) })));
      await onSaved();
    } catch { setErr(t.errors.generic); setSaving(false); }
  };
  return (
    <View style={{ gap: 10 }}>
      {rows.filter((p) => p.proposal).map((p) => (
        <View key={p.id} style={{ gap: 6, borderTopWidth: 1, borderTopColor: C.line, paddingTop: 8 }}>
          <View style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
            <Btn small kind={activeKey === p.id ? 'primary' : 'plain'} icon="play" label={`${clock(p.start)}–${clock(p.end)}`} onPress={() => onPlay({ start: p.start, end: p.end, key: p.id })} />
            <Small style={{ flex: 1 }}>{p.decision === 'accept' ? t.review.accepted : p.decision === 'discard' ? t.review.discarded : t.review.undecided}</Small>
          </View>
          <Row>
            <Chip label={t.review.accept} on={p.decision === 'accept'} onPress={() => set(p.id, 'accept')} />
            <Chip label={t.review.discard} on={p.decision === 'discard'} onPress={() => set(p.id, 'discard')} />
          </Row>
        </View>
      ))}
      {!!err && <Notice tone="error">{err}</Notice>}
      <Small>{t.review.saveHint}</Small>
      <Btn testID="proposals-save" kind="primary" busy={saving} disabled={decided === 0} label={t.confirmSave} onPress={() => void save()} />
    </View>
  );
}
