import { useEffect, useMemo, useRef, useState } from 'react';
import { COURT_L, COURT_SEGMENTS, COURT_W, courtPolylines, LANDMARKS, MarkedPoint, MIN_POINTS, solveCalibration } from '../../shared/court';
import { api, ApiError, CalibrationState, Selection } from '../api';
import { clock, fill, useT } from '../i18n';

const inSeg = (s: { start: number; end: number }, t: number) => t >= s.start - 0.26 && t <= s.end + 0.26;

/**
 * Manual court calibration: the user marks known floor landmarks on one clear frame. The projected court
 * is drawn live from the same fit the server will run; saving is possible only when the hold-out check passes.
 */
export function CourtMarker({ videoId, onDone, onCancel }: { videoId: string; onDone: () => void | Promise<void>; onCancel: () => void }) {
  const t = useT();
  const [sel, setSel] = useState<Selection | null>(null);
  const [cal, setCal] = useState<CalibrationState | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [frame, setFrame] = useState(0);
  const [pts, setPts] = useState<MarkedPoint[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef(false);

  useEffect(() => {
    (async () => {
      try {
        const [s, c] = await Promise.all([api.selection(videoId), api.calibration(videoId)]);
        // frames the marking can apply to: inside a static camera segment (a moving picture has no single court)
        const usable = s.keyframes.filter((k) => c.segments.some((g) => g.static && inSeg(g, k.t)));
        const u: Record<string, string> = {};
        const names = usable.map((k) => k.file);
        for (let i = 0; i < names.length; i += 150) Object.assign(u, (await api.mediaUrls(videoId, names.slice(i, i + 150))).urls);
        setUrls(u);
        setSel({ ...s, keyframes: usable });
        setCal(c);
        // start on a frame of a segment that still has no calibration; reopen an earlier marking for editing
        const want = c.segments.find((g) => g.static && !g.source) ?? c.segments.find((g) => g.static && g.source === 'manual') ?? c.segments.find((g) => g.static);
        const prev = want && c.manual.find((m) => Math.abs(m.start - want.start) < 0.01);
        const i = usable.findIndex((k) => (prev ? Math.abs(k.t - prev.t) < 0.05 : !!want && inSeg(want, k.t)));
        setFrame(Math.max(0, i));
        if (prev) setPts(prev.points);
      } catch { setErr(t.errors.generic); }
    })();
  }, [videoId]);

  const kf = sel?.keyframes[frame];
  const seg = kf && cal ? cal.segments.find((g) => g.static && inSeg(g, kf.t)) ?? null : null;
  const W = cal?.width ?? 16, H = cal?.height ?? 9;
  const solved = useMemo(() => (pts.length >= 4 ? solveCalibration(W, H, pts) : null), [pts, W, H]);
  const lines = useMemo(() => (solved?.model ? courtPolylines(solved.model) : []), [solved]);
  const byId = new Map(pts.map((p) => [p.id, p]));
  const cur = active ? byId.get(active) : undefined;

  if (!sel || !cal) return err ? <p className="notice error" role="alert">{err}</p> : <p className="muted">{t.loading}</p>;
  if (!sel.keyframes.length) return (
    <div className="card stack" role="alert">
      <h2>{t.court.title}</h2>
      <p>{t.court.moving}</p>
      <button className="btn" onClick={onCancel}>{t.back}</button>
    </div>
  );

  const toImage = (e: { clientX: number; clientY: number }) => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: Math.max(0, Math.min(W, ((e.clientX - r.left) / r.width) * W)), y: Math.max(0, Math.min(H, ((e.clientY - r.top) / r.height) * H)) };
  };
  const place = (id: string, x: number, y: number) => setPts((p) => [...p.filter((q) => q.id !== id), { id, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }]);
  const down = (e: React.PointerEvent) => {
    if (!active) return;
    drag.current = true;
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    const q = toImage(e);
    place(active, q.x, q.y);
  };
  const move = (e: React.PointerEvent) => { if (drag.current && active) { const q = toImage(e); place(active, q.x, q.y); } };
  const nudge = (dx: number, dy: number) => { if (cur) place(cur.id, Math.max(0, Math.min(W, cur.x + dx)), Math.max(0, Math.min(H, cur.y + dy))); };
  const pickFrame = (i: number) => {
    const next = sel.keyframes[i];
    const s2 = cal.segments.find((g) => g.static && inSeg(g, next.t));
    // marks stay valid on another frame of the same static segment; a different segment is a different picture
    if (!seg || !s2 || s2.start !== seg.start) { setPts(cal.manual.find((m) => s2 && Math.abs(m.start - s2.start) < 0.01)?.points ?? []); setActive(null); }
    setFrame(i);
  };

  const save = async () => {
    if (!kf || !solved?.ok) return;
    setSaving(true);
    setErr(null);
    try { await api.saveCalibration(videoId, kf.t, pts); await onDone(); }
    catch (e) {
      const d = e instanceof ApiError ? (e.data as { problem?: string } | undefined) : undefined;
      setErr(d?.problem ? t.court.problems[d.problem] ?? t.errors.generic : t.errors.generic);
      setSaving(false);
    }
  };
  const clear = async () => {
    setSaving(true);
    try { await api.clearCalibration(videoId); await onDone(); } catch { setErr(t.errors.generic); setSaving(false); }
  };

  const status = !solved || pts.length < MIN_POINTS ? fill(t.court.needMore, { n: pts.length, min: MIN_POINTS })
    : solved.ok ? fill(t.court.checked, { n: solved.check!.holdOut.length, m: solved.check!.maxHoldOutM.toFixed(1) })
    : fill(t.court.problems[solved.problem ?? ''] ?? t.errors.generic, { name: solved.landmark ? t.court.landmarks[solved.landmark] ?? '' : '' });
  const zoom = Math.max(W, H) * 0.07; // half-size of the magnified area, in video pixels
  const dot = Math.max(W, H) * 0.008;

  return (
    <div className="stack">
      <div className="card stack">
        <h2>{t.court.title}</h2>
        <p className="muted">{t.court.hint}</p>
        {seg && <p className="muted small">{fill(t.court.appliesTo, { s: `\u2066${clock(seg.start)}`, e: `${clock(seg.end)}\u2069` })}</p>}

        <div className="frame" style={{ aspectRatio: `${W} / ${H}` }}>
          {kf && <img src={urls[kf.file]} alt="" draggable={false} />}
          <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className={`marker ${active ? 'placing' : ''}`}
            onPointerDown={down} onPointerMove={move} onPointerUp={() => { drag.current = false; }} onPointerCancel={() => { drag.current = false; }}>
            {lines.map((l, i) => <polyline key={i} className={`proj ${solved?.ok ? 'ok' : ''}`} points={l.map((p) => p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" />)}
            {pts.map((p) => (
              <g key={p.id} className={`lm ${p.id === active ? 'on' : ''} ${solved?.landmark === p.id ? 'bad' : ''}`} onPointerDown={(e) => { if (p.id !== active) { e.stopPropagation(); setActive(p.id); } }}>
                <circle cx={p.x} cy={p.y} r={dot * 2.6} className="hit" />
                <circle cx={p.x} cy={p.y} r={dot} vectorEffect="non-scaling-stroke" />
                <text x={p.x} y={p.y - dot * 1.8} fontSize={H * 0.038} textAnchor="middle">{LANDMARKS.findIndex((l) => l.id === p.id) + 1}</text>
              </g>
            ))}
          </svg>
        </div>
        <div className="row">
          <button className="btn small" disabled={frame <= 0} onClick={() => pickFrame(frame - 1)}>{t.prevFrame}</button>
          <input className="grow" type="range" min={0} max={sel.keyframes.length - 1} value={frame} onChange={(e) => pickFrame(Number(e.target.value))} aria-label={t.frame} />
          <button className="btn small" disabled={frame >= sel.keyframes.length - 1} onClick={() => pickFrame(frame + 1)}>{t.nextFrame}</button>
          <span className="muted small" dir="ltr">{kf ? clock(kf.t) : ''}</span>
        </div>
      </div>

      <div className="card stack">
        <p className="prompt" aria-live="polite">{active ? fill(cur ? t.court.adjust : t.court.tapFrame, { name: t.court.landmarks[active] }) : t.court.pick}</p>
        <div className="row courtrow">
          <div className="diagram">
            <span className="muted small">{t.court.far}</span>
            <svg viewBox={`-1.6 -1.6 ${COURT_W + 3.2} ${COURT_L + 3.2}`} role="group" aria-label={t.court.diagram}>
              <rect x={0} y={0} width={COURT_W} height={COURT_L} className="floor" />
              {COURT_SEGMENTS.map(([a, b], i) => <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className={i === 7 ? 'net' : ''} />)}
              {LANDMARKS.map((l, i) => (
                <g key={l.id} role="button" tabIndex={0} aria-label={t.court.landmarks[l.id]} aria-pressed={active === l.id}
                  className={`dl ${byId.has(l.id) ? 'done' : ''} ${active === l.id ? 'on' : ''}`}
                  onClick={() => setActive(active === l.id ? null : l.id)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setActive(l.id); } }}>
                  <circle cx={l.x} cy={l.y} r={1.9} className="hit" />
                  <circle cx={l.x} cy={l.y} r={1.05} />
                  <text x={l.x} y={l.y + 0.45} fontSize={1.25} textAnchor="middle">{i + 1}</text>
                </g>
              ))}
            </svg>
            <span className="muted small">{t.court.near}</span>
          </div>
          <div className="stack tight grow">
            {cur && kf ? (
              <>
                <svg className="loupe" viewBox={`${cur.x - zoom} ${cur.y - zoom} ${zoom * 2} ${zoom * 2}`} aria-hidden="true">
                  <image href={urls[kf.file]} x={0} y={0} width={W} height={H} preserveAspectRatio="none" />
                  {lines.map((l, i) => <polyline key={i} className={`proj ${solved?.ok ? 'ok' : ''}`} points={l.map((p) => p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" />)}
                  <path className="cross" d={`M${cur.x - zoom} ${cur.y}H${cur.x - zoom * 0.12}M${cur.x + zoom * 0.12} ${cur.y}H${cur.x + zoom}M${cur.x} ${cur.y - zoom}V${cur.y - zoom * 0.12}M${cur.x} ${cur.y + zoom * 0.12}V${cur.y + zoom}`} vectorEffect="non-scaling-stroke" />
                </svg>
                <div className="nudge" dir="ltr">
                  <button className="btn small" aria-label={t.court.left} onClick={() => nudge(-1, 0)}>←</button>
                  <button className="btn small" aria-label={t.court.up} onClick={() => nudge(0, -1)}>↑</button>
                  <button className="btn small" aria-label={t.court.down} onClick={() => nudge(0, 1)}>↓</button>
                  <button className="btn small" aria-label={t.court.right} onClick={() => nudge(1, 0)}>→</button>
                </div>
                <button className="btn small danger" onClick={() => { setPts((p) => p.filter((q) => q.id !== cur.id)); }}>{t.court.remove}</button>
              </>
            ) : <p className="muted small">{t.court.skip}</p>}
          </div>
        </div>

        <p className={`notice ${solved && pts.length >= MIN_POINTS && !solved.ok ? 'error' : ''}`} role="status">{status}</p>
        {solved?.ok && <p className="muted small">{t.court.lookAtLines}</p>}
        {err && <p className="notice error" role="alert">{err}</p>}
        <button className="btn primary big" disabled={!solved?.ok || saving} onClick={save}>{t.court.save}</button>
        <div className="row">
          {pts.length > 0 && <button className="btn small" disabled={saving} onClick={() => { setPts([]); setActive(null); }}>{t.court.reset}</button>}
          {cal.manual.length > 0 && <button className="btn small danger" disabled={saving} onClick={clear}>{t.court.clear}</button>}
          <span className="grow" />
          <button className="btn" disabled={saving} onClick={onCancel}>{t.cancel}</button>
        </div>
      </div>
    </div>
  );
}
