import { useEffect, useMemo, useRef, useState } from 'react';
import type { Finding, Role } from '../../shared/coach/types';
import { api, CalibrationState, PointRow, Selection, VideoDetail } from '../api';
import { clock, fill, useT } from '../i18n';

interface Segment { start: number; end: number; key: string }

// Playback padding around an exchange. The exchange itself runs from its first to its last hit; the padding
// only makes it watchable (the serve preparation, the ball dying) and is never stored as part of it.
const PAD_BEFORE = 1.5, PAD_AFTER = 1.0;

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

export function ReportView({ detail, reload, onFixIdentity, onMarkCourt }: { detail: VideoDetail; reload: () => Promise<unknown>; onFixIdentity: () => void; onMarkCourt: () => void }) {
  const t = useT();
  const { video: v, report, points } = detail;
  const videoRef = useRef<HTMLVideoElement>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [sel, setSel] = useState<Selection | null>(null);
  const [seg, setSeg] = useState<Segment | null>(null);
  const [slow, setSlow] = useState(false);
  const [overlay, setOverlay] = useState(true);
  const [now, setNow] = useState(0);
  const [editing, setEditing] = useState(false);
  const [cal, setCal] = useState<CalibrationState | null>(null);

  useEffect(() => {
    api.mediaUrls(v.id, ['playback.mp4']).then((r) => setSrc(r.urls['playback.mp4'])).catch(() => setSrc(null));
  }, [v.id]);
  // the court state and the overlay data depend on the saved calibration: reload them with every revision
  useEffect(() => {
    api.selection(v.id).then(setSel).catch(() => setSel(null));
    api.calibration(v.id).then(setCal).catch(() => setCal(null));
  }, [v.id, v.analysisRev]);

  // segment playback: stop at the end of the evidence interval
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    let raf = 0;
    const loop = () => {
      setNow(el.currentTime);
      if (seg && !el.paused && el.currentTime >= seg.end) el.pause();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [seg, src]);
  useEffect(() => { if (videoRef.current) videoRef.current.playbackRate = slow ? 0.5 : 1; }, [slow, src, seg]);

  const play = (s: Segment) => {
    const el = videoRef.current;
    if (!el) return;
    setSeg(s);
    const go = () => { el.currentTime = s.start; el.playbackRate = slow ? 0.5 : 1; el.play().catch(() => { /* user gesture required: controls remain */ }); };
    if (el.readyState >= 1) go(); else el.addEventListener('loadedmetadata', go, { once: true });
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const roleOf = useMemo(() => {
    const m = new Map<number, Role>();
    if (v.identity) for (const r of ['me', 'partner', 'opp1', 'opp2'] as Role[]) for (const id of v.identity[r] ?? []) m.set(id, r);
    return m;
  }, [v.identity]);
  const boxes = overlay && sel ? sel.tracks.filter((tr) => roleOf.get(tr.id) === 'me' || roleOf.get(tr.id) === 'partner').map((tr) => ({ r: roleOf.get(tr.id)!, b: lerpBox(tr.path, now) })).filter((x) => x.b) : [];

  // A report from an earlier revision describes other players or other boundaries (the selected player was
  // switched, or the points were edited): it is hidden until the recomputed one arrives, never shown as current.
  const r = report?.current ? report.data : undefined;
  const pointIdx = new Map(points.map((p) => [p.id, p.idx]));
  const multi = points.length > 1;
  const W = v.width ?? 16, H = v.height ?? 9;
  // the offer to select yourself is made once per video; the button at the end of the report stays
  const skipKey = `mpc-skip-me-${v.id}`;
  const [skipped, setSkipped] = useState(() => { try { return localStorage.getItem(skipKey) === '1'; } catch { return false; } });
  const skip = () => { try { localStorage.setItem(skipKey, '1'); } catch { /* private mode: skipped for this visit */ } setSkipped(true); };
  const analyzing = v.status === 'analyzing' || (report && !report.current) || points.some((p) => p.status === 'pending');

  return (
    <div className="stack">
      <div className="player">
        <div className="frame" style={{ aspectRatio: `${W} / ${H}` }}>
          {src && <video ref={videoRef} src={src} controls playsInline preload="metadata" onPlay={() => { /* manual play outside a segment clears the stop point */ const el = videoRef.current!; if (seg && (el.currentTime < seg.start - 0.5 || el.currentTime >= seg.end)) setSeg(null); }} />}
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="overlay">
            {boxes.map((x, i) => (
              <g key={i} className={`tbox r-${x.r}`}>
                <ellipse cx={(x.b![0] + x.b![2]) / 2} cy={x.b![3]} rx={(x.b![2] - x.b![0]) * 0.6} ry={(x.b![2] - x.b![0]) * 0.18} vectorEffect="non-scaling-stroke" />
                <text x={(x.b![0] + x.b![2]) / 2} y={Math.max(x.b![1] - H * 0.012, H * 0.04)} fontSize={H * 0.034} textAnchor="middle">{t.roles[x.r]}</text>
              </g>
            ))}
          </svg>
        </div>
        <div className="row controls">
          {seg && <button className="btn small primary" onClick={() => play(seg)}>{t.replay} <span dir="ltr">{clock(seg.start)}–{clock(seg.end)}</span></button>}
          <label className={`chip ${slow ? 'on' : ''}`}><input type="checkbox" checked={slow} onChange={() => setSlow((s) => !s)} />{t.slow}</label>
          <label className={`chip ${overlay ? 'on' : ''}`}><input type="checkbox" checked={overlay} onChange={() => setOverlay((s) => !s)} />{t.overlay}</label>
        </div>
        {v.duration && r?.timeline && r.timeline.length > 0 && (
          <>
            <div className="timeline states" dir="ltr" aria-label={t.clipTimeline.title} data-testid="state-timeline">
              {r.timeline.map((s, i) => {
                const style = { insetInlineStart: `${(s.start / v.duration!) * 100}%`, inlineSize: `${Math.max(0.6, ((s.end - s.start) / v.duration!) * 100)}%` };
                const label = `${t.clipTimeline.states[s.state]} ${clock(s.start)}–${clock(s.end)}`;
                return s.state === 'play' || s.state === 'uncertain'
                  ? <button key={i} className={`tl st-${s.state} ${r.featured && Math.abs(r.featured.start - s.start) < 0.05 ? 'featured' : ''}`} style={style} title={label} aria-label={label} onClick={() => play({ start: Math.max(0, s.start - PAD_BEFORE), end: Math.min(v.duration!, s.end + PAD_AFTER), key: `tl-${i}` })} />
                  : <i key={i} className={`tl st-${s.state}`} style={style} title={label} />;
              })}
              <i className="cursor" style={{ insetInlineStart: `${(now / v.duration) * 100}%` }} />
            </div>
            <p className="legend muted small">
              {(['play', 'uncertain', 'preparation', 'ball_collection', 'pause'] as const).filter((k) => r.timeline!.some((s) => s.state === k)).map((k) => <span key={k}><i className={`dot st-${k}`} />{t.clipTimeline.states[k]}</span>)}
            </p>
          </>
        )}
        {v.duration && points.length > 0 && !r?.timeline && (
          <div className="timeline" dir="ltr" aria-label={t.points}>
            {points.map((p) => (
              <button key={p.id} className={`tl s-${p.status} ${p.source === 'auto' && p.status === 'unconfirmed' ? 'proposal' : ''} ${seg?.key === p.id ? 'on' : ''}`}
                title={p.source === 'auto' && p.status === 'unconfirmed' ? t.review.proposal : fill(t.point, { n: p.idx + 1 })}
                style={{ insetInlineStart: `${(p.start_s / v.duration!) * 100}%`, inlineSize: `${Math.max(1.5, ((p.end_s - p.start_s) / v.duration!) * 100)}%` }}
                onClick={() => play({ start: p.start_s, end: p.end_s, key: p.id })}>{multi ? p.idx + 1 : ''}</button>
            ))}
            <i className="cursor" style={{ insetInlineStart: `${(now / v.duration) * 100}%` }} />
          </div>
        )}
      </div>

      {!analyzing && r && (() => {
        // one line that says where this analysis stands: waiting for the user, done, or done with limited evidence
        const waiting = r.needsConfirmation;
        const limited = !waiting && (r.findings.length === 0 || (r.sections ?? []).some((s) => (s.key === 'court' || s.key === 'players' || s.key === 'play') && s.status !== 'ok'));
        const st = waiting ? 'confirm' : limited ? 'partial' : 'complete';
        return <p className="row statusline" role="status"><span className={`pill st-${st}`}>{t.reportState[st]}</span><span className="muted small grow">{t.reportStateHint[st]}</span></p>;
      })()}

      {analyzing && <p className="notice" role="status" aria-live="polite">{report ? t.outdated : t.analyzingTitle}</p>}

      {!analyzing && r?.featured && (
        <section className="card stack tight featured" data-testid="featured">
          <h2>{t.clipTimeline.featuredTitle} <span className="muted small" dir="ltr">{clock(r.featured.start)}–{clock(r.featured.end)}</span>{r.featured.partial && <span className="pill">{t.clipTimeline.partial}</span>}</h2>
          <p>{r.featured.note}</p>
          <button className="btn primary big" onClick={() => play({ start: Math.max(0, r.featured!.start - PAD_BEFORE), end: Math.min(v.duration ?? r.featured!.end, r.featured!.end + PAD_AFTER), key: 'featured' })}>▶ {t.clipTimeline.playFeatured}</button>
        </section>
      )}

      {!analyzing && r && !v.identity && !skipped && (
        <section className="card stack tight notice" role="status">
          <h3>{t.personalTitle}</h3>
          <p>{t.personalBody}</p>
          <div className="row">
            <button className="btn primary" onClick={onFixIdentity}>{t.personalCta}</button>
            <button className="btn" onClick={skip}>{t.personalSkip}</button>
          </div>
        </section>
      )}

      {/* automatic proposals are reviewed here, next to the video: accept, adjust or discard each one */}
      {!analyzing && !editing && !r?.timeline && points.some((p) => p.source === 'auto' && p.status === 'unconfirmed') && (
        <section className="card stack tight notice">
          <h3>{t.confirmTitle}</h3>
          <p>{t.confirmBody}</p>
          <ProposalReview key={points.map((p) => `${p.id}:${p.start_s}:${p.end_s}:${p.status}`).join('|')} videoId={v.id} duration={v.duration ?? 0} points={points} now={now} activeKey={seg?.key ?? null}
            onPlay={(s) => play(s)} onSaved={reload} />
        </section>
      )}
      {/* with the exchange detector an uncertain stretch is not a task: reviewing it is offered, folded away */}
      {!analyzing && !editing && r?.timeline && points.some((p) => p.source === 'auto' && p.status === 'unconfirmed') && (
        <details className="card stack tight">
          <summary>{t.clipTimeline.optionalReview}</summary>
          <p className="muted small">{t.clipTimeline.optionalReviewBody}</p>
          <ProposalReview key={points.map((p) => `${p.id}:${p.start_s}:${p.end_s}:${p.status}`).join('|')} videoId={v.id} duration={v.duration ?? 0} points={points.filter((p) => p.source !== 'auto' || p.status === 'unconfirmed')} now={now} activeKey={seg?.key ?? null}
            onPlay={(s) => play(s)} onSaved={reload} />
        </details>
      )}

      {cal && (() => {
        const steady = cal.segments.filter((s) => s.static);
        const open = steady.some((s) => !s.source);
        const anyCal = cal.segments.some((s) => s.source);
        if (!steady.length) return anyCal ? null : <section className="card stack tight notice" role="status"><h3>{t.court.failedTitle}</h3><p>{t.court.moving}</p></section>;
        if (open) return (
          <section className="card stack tight notice" role="status">
            <h3>{t.court.failedTitle}</h3>
            <p>{t.court.failedBody}</p>
            {cal.segments.some((s) => !s.static) && <p className="small">{t.court.movingPartial}</p>}
            <button className="btn primary" onClick={onMarkCourt}>{t.court.cta}</button>
          </section>
        );
        return null;
      })()}

      {r && (
        <>
          {r.summary.filter((s) => s !== r.featured?.note).map((s, i) => <p key={i} className="lede">{s}</p>)}

          {multi && r.priorities.length > 0 && (
            <section className="stack">
              <h2>{t.priorities}</h2>
              {r.priorities.map((p) => (
                <article key={p.type} className="card stack tight prio">
                  <h3><span className="rank">{p.rank}</span>{p.title}</h3>
                  <p className="muted small">{p.why}</p>
                  <p><strong>{t.tryNext}: </strong>{p.action}</p>
                  {p.drill && <p><strong>{t.drill}: </strong>{p.drill}</p>}
                  <div className="chips">
                    {p.examples.map((e, i) => <button key={i} className="btn small" onClick={() => play({ ...e, key: `prio-${p.type}-${i}` })}>▶ {fill(t.point, { n: (pointIdx.get(e.pointId) ?? 0) + 1 })} <span dir="ltr">{clock(e.start)}</span></button>)}
                  </div>
                </article>
              ))}
            </section>
          )}

          {/* personal report: what worked first, then what to improve; a general report keeps one list */}
          {(r.general ? [['all', t.findings] as const] : [['positive', t.clipTimeline.strengths] as const, ['adjustment', t.clipTimeline.improvements] as const, ['context', t.findings] as const]).map(([kind, title]) => {
            const fs = kind === 'all' ? r.findings : r.findings.filter((f) => f.kind === kind);
            return fs.length > 0 && <section key={kind} className="stack" data-testid={`findings-${kind}`}>
              <h2>{title}</h2>
              {fs.map((f) => <FindingCard key={f.id} f={f} active={seg?.key === f.id} pointLabel={multi && f.pointId ? fill(t.point, { n: (pointIdx.get(f.pointId) ?? 0) + 1 }) : null} onPlay={(s) => play(s)} />)}
            </section>;
          })}

          {multi && r.patterns.length > 0 && (
            <section className="stack">
              <h2>{t.patterns}</h2>
              {r.patterns.map((p) => (
                <article key={p.type} className={`card stack tight k-${p.kind}`}>
                  <h3>{p.title}</h3>
                  <p className="muted small">{fill(t.inPoints, { k: p.occurrences, n: p.eligible })}</p>
                  <div className="chips">
                    {p.examples.map((e, i) => <button key={i} className="btn small" onClick={() => play({ ...e, key: `pat-${p.type}-${i}` })}>▶ {t.example} <span dir="ltr">{clock(e.start)}</span></button>)}
                    {p.contrast && <button className="btn small" onClick={() => play({ ...p.contrast!, key: `con-${p.type}` })}>▶ {p.contrast.note}</button>}
                  </div>
                </article>
              ))}
            </section>
          )}

          {r.sections && r.sections.length > 0 && (
            <section className="card stack tight">
              <h3>{t.measuredTitle}</h3>
              {r.sections.map((s) => (
                <div key={s.key} className="stack tight sect">
                  <div className="row"><strong className="grow">{s.title}</strong><span className={`pill m-${s.status}`}>{t.sectionStatus[s.status]}</span></div>
                  <ul className="plain small">{s.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
                </div>
              ))}
            </section>
          )}

          <section className="card stack tight">
            <h3>{t.coverage}</h3>
            <p className="muted small">{fill(t.coverageLine, { a: r.coverage.points.analyzed, p: r.coverage.points.partial, s: r.coverage.points.skipped, f: r.coverage.points.failed })} · <span dir="ltr">{clock(r.coverage.analyzedSeconds + r.coverage.partialSeconds)} / {clock(r.coverage.totalSeconds)}</span></p>
            <details>
              <summary>{t.limitations}</summary>
              <ul className="plain">{r.limitations.map((l, i) => <li key={i}>{l}</li>)}</ul>
            </details>
            {r.engine.llm && <p className="muted small">{t.aiPolished}</p>}
          </section>
        </>
      )}

      <section className="card stack tight">
        <div className="row">
          <h3 className="grow">{t.points}</h3>
          <button className="btn small" onClick={() => setEditing((e) => !e)}>{t.editPoints}</button>
        </div>
        {editing
          ? <PointsEditor videoId={v.id} duration={v.duration ?? 0} points={points} now={now} onSaved={async () => { await reload(); setEditing(false); }} />
          : (
            <ul className="plain pts">
              {points.map((p) => (
                <li key={p.id} className="row">
                  <button className="btn small" onClick={() => play({ start: p.start_s, end: p.end_s, key: p.id })}>▶ {fill(t.point, { n: p.idx + 1 })}</button>
                  <span className="grow muted small" dir="ltr">{clock(p.start_s)}–{clock(p.end_s)}</span>
                  <span className={`pill s-${p.status}`} title={p.status_detail ?? ''}>{t.pointStatus[p.status]}</span>
                  <button className="btn small" onClick={() => api.rerunPoint(v.id, p.id).then(reload)}>{t.rerun}</button>
                </li>
              ))}
            </ul>
          )}
        {!editing && !r?.timeline && points.some((p) => p.source === 'auto' && p.status === 'unconfirmed') && <p className="muted small">{t.proposed}</p>}
        {!editing && points.filter((p) => p.status_detail).map((p) => <p key={p.id} className="muted small">{fill(t.point, { n: p.idx + 1 })}: {p.status_detail}</p>)}
      </section>
      <button className="btn" onClick={onFixIdentity}>{v.identity ? t.changeIdentity : t.personalCta}</button>
      {cal?.manual.length ? <div className="row"><span className="muted small grow">{t.court.manualNote}</span><button className="btn small" onClick={onMarkCourt}>{t.court.edit}</button></div> : null}
    </div>
  );
}

function FindingCard({ f, active, pointLabel, onPlay }: { f: Finding; active: boolean; pointLabel: string | null; onPlay: (s: Segment) => void }) {
  const t = useT();
  return (
    <article className={`card stack tight finding k-${f.kind} ${active ? 'active' : ''}`}>
      <div className="row">
        <span className={`pill k-${f.kind}`}>{f.kind === 'positive' ? t.positive : f.kind === 'context' ? t.observation : t.adjustment}</span>
        {pointLabel && <span className="muted small">{pointLabel}</span>}
        <span className="grow" />
        <span className="muted small">{t.confidence[f.confidence]}</span>
      </div>
      <h3>{f.title}</h3>
      <button className="btn primary watch" onClick={() => onPlay({ ...f.evidence, key: f.id })}>▶ {t.watch} <bdi dir="ltr">{clock(f.evidence.start)}–{clock(f.evidence.end)}</bdi></button>
      <div>
        <strong>{t.whatWeSaw}</strong>
        <ul className="moments">
          {f.moments.map((m, i) => (
            <li key={i}><button className="ts" dir="ltr" onClick={() => onPlay({ start: Math.max(0, m.t - 1), end: Math.min(f.evidence.end > m.t ? f.evidence.end : m.t + 5, m.t + 8), key: f.id })}>{clock(m.t)}</button> {m.text}</li>
          ))}
        </ul>
      </div>
      <p><strong>{t.meaning}: </strong>{f.interpretation}</p>
      <p className="action">{f.kind !== 'context' && <strong>{t.tryNext}: </strong>}{f.action}</p>
      {f.drill && <p><strong>{t.drill}: </strong>{f.drill}</p>}
      {(f.alternative || f.missingEvidence.length > 0) && (
        <details>
          <summary>{t.otherExplanation}</summary>
          {f.alternative && <p>{f.alternative}</p>}
          {f.missingEvidence.length > 0 && <><strong className="small">{t.missing}</strong><ul className="plain">{f.missingEvidence.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
        </details>
      )}
    </article>
  );
}

type Decision = 'accept' | 'discard' | null;

/**
 * Review of automatic proposals. Nothing is sent until "save": accepted intervals are confirmed (adjusted ones
 * with their new boundaries), discarded ones are removed, undecided ones stay proposals and stay unanalysed.
 */
function ProposalReview({ videoId, duration, points, now, activeKey, onPlay, onSaved }: { videoId: string; duration: number; points: PointRow[]; now: number; activeKey: string | null; onPlay: (s: Segment) => void; onSaved: () => void }) {
  const t = useT();
  const [rows, setRows] = useState(() => points.map((p) => ({ id: p.id, start: p.start_s, end: p.end_s, proposal: p.source === 'auto' && p.status === 'unconfirmed', decision: null as Decision, open: false })));
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = (id: string, patch: Partial<(typeof rows)[number]>) => { setErr(null); setRows((r) => r.map((x) => (x.id === id ? { ...x, ...patch } : x))); };
  const clamp = (x: number) => Math.max(0, Math.min(duration, Math.round(x * 10) / 10));
  const kept = rows.filter((x) => x.decision !== 'discard').sort((a, b) => a.start - b.start);
  const decided = rows.filter((x) => x.proposal && x.decision).length;
  const valid = kept.every((p, i) => p.end > p.start && (i === 0 || p.start >= kept[i - 1].end));
  const save = async () => {
    if (!kept.length) return setErr(t.review.keepOne);
    if (!valid) return setErr(t.pointsInvalid);
    setSaving(true);
    try {
      await api.setPoints(videoId, kept.map((p) => ({ id: p.id, start: p.start, end: p.end, ...(p.proposal && p.decision === 'accept' ? { confirmed: true } : {}) })));
      onSaved();
    } catch { setErr(t.errors.generic); setSaving(false); }
  };
  return (
    <div className="stack tight">
      {rows.filter((x) => x.proposal).map((p) => (
        <div key={p.id} className={`stack tight proposal d-${p.decision ?? 'none'}`}>
          <div className="row">
            <button className={`btn small ${activeKey === p.id ? 'primary' : ''}`} onClick={() => onPlay({ start: p.start, end: p.end, key: p.id })}>▶ <bdi dir="ltr">{clock(p.start)}–{clock(p.end)}</bdi></button>
            <span className="grow muted small" aria-live="polite">{p.decision === 'accept' ? t.review.accepted : p.decision === 'discard' ? t.review.discarded : t.review.undecided}</span>
          </div>
          <div className="row verdict">
            <button className={`btn small ${p.decision === 'accept' && !p.open ? 'primary' : ''}`} aria-pressed={p.decision === 'accept'} onClick={() => set(p.id, { decision: 'accept', open: false })}>{t.review.accept}</button>
            <button className={`btn small ${p.open ? 'primary' : ''}`} aria-expanded={p.open} onClick={() => set(p.id, { open: !p.open, decision: 'accept' })}>{t.review.adjust}</button>
            <button className={`btn small ${p.decision === 'discard' ? 'danger on' : ''}`} aria-pressed={p.decision === 'discard'} onClick={() => set(p.id, { decision: 'discard', open: false })}>{t.review.discard}</button>
          </div>
          {p.open && (
            <div className="row editrow">
              {(['start', 'end'] as const).map((k) => (
                <label key={k} className="small stack tight">
                  {k === 'start' ? t.pointStart : t.pointEnd}
                  <span className="row">
                    <input type="number" inputMode="decimal" step={0.1} min={0} max={duration} value={p[k]} onChange={(e) => set(p.id, { [k]: clamp(Number(e.target.value)) })} dir="ltr" />
                    <button className="btn small" onClick={() => set(p.id, { [k]: clamp(now) })}>{t.review.fromPlayer} <bdi dir="ltr">{clock(now)}</bdi></button>
                  </span>
                </label>
              ))}
            </div>
          )}
        </div>
      ))}
      {err && <p className="notice error" role="alert">{err}</p>}
      <div className="row">
        <span className="grow muted small">{t.review.saveHint}</span>
        <button className="btn primary" disabled={saving || decided === 0} onClick={save}>{t.confirmSave}</button>
      </div>
    </div>
  );
}

function PointsEditor({ videoId, duration, points, now, onSaved }: { videoId: string; duration: number; points: PointRow[]; now: number; onSaved: () => void }) {
  const t = useT();
  const [rows, setRows] = useState(() => points.map((p) => ({ id: p.id as string | undefined, start: p.start_s, end: p.end_s })));
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const upd = (i: number, k: 'start' | 'end', val: number) => setRows((r) => r.map((x, j) => (j === i ? { ...x, [k]: Math.max(0, Math.min(duration, Math.round(val * 10) / 10)) } : x)));
  const sorted = [...rows].sort((a, b) => a.start - b.start);
  const valid = sorted.length > 0 && sorted.every((p, i) => p.end > p.start && (i === 0 || p.start >= sorted[i - 1].end));
  const save = async () => {
    if (!valid) return setErr(t.pointsInvalid);
    setSaving(true);
    try { await api.setPoints(videoId, sorted.map((p) => ({ ...p, confirmed: true }))); onSaved(); } catch { setErr(t.errors.generic); setSaving(false); }
  };
  return (
    <div className="stack tight">
      {rows.map((p, i) => (
        <div key={p.id ?? `n${i}`} className="row editrow">
          <span className="small">{i + 1}</span>
          {(['start', 'end'] as const).map((k) => (
            <label key={k} className="small stack tight">
              {k === 'start' ? t.pointStart : t.pointEnd}
              <span className="row">
                <input type="number" inputMode="decimal" step={0.1} min={0} max={duration} value={p[k]} onChange={(e) => upd(i, k, Number(e.target.value))} dir="ltr" />
                <button className="btn small" title={t.setToCurrent} onClick={() => upd(i, k, now)}>⌖</button>
              </span>
            </label>
          ))}
          <button className="btn small danger" disabled={rows.length <= 1} onClick={() => setRows((r) => r.filter((_, j) => j !== i))}>{t.removePoint}</button>
        </div>
      ))}
      {err && <p className="notice error" role="alert">{err}</p>}
      <div className="row">
        <button className="btn small" onClick={() => setRows((r) => [...r, { id: undefined, start: Math.round(now * 10) / 10, end: Math.min(duration, Math.round((now + 10) * 10) / 10) }])}>{t.addPoint}</button>
        <span className="grow" />
        <button className="btn primary" disabled={saving} onClick={save}>{points.some((p) => p.source === 'auto') ? t.confirmSave : t.save}</button>
      </div>
    </div>
  );
}
