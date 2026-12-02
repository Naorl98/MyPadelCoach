// The five photos of a listing: a swipeable strip, and a full-screen viewer with zoom.
import { useContext, useEffect, useRef, useState, type ComponentType } from 'react';
import { reduceMotion } from '../prefs';
import type { ViewerProps } from '../racket3d/Viewer';
import { fill, I18n } from '../i18n';
import { useX } from '../strings';
import { useModal } from './dialog';

export interface Shot { angle: string; label: string; url: string | null }

/** A chevron that points to the previous or the next photo; styles.css turns it for the reading direction. */
const Arrow = ({ flip }: { flip?: boolean }) => (
  <svg className={`arr ${flip ? 'next' : 'prev'}`} viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 5l7 7-7 7" /></svg>
);

const MAX = 4;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Full-screen viewer: pinch, wheel, double-tap, the + and − buttons or keys zoom; dragging pans; a swipe at 1x changes the photo. */
function Zoom({ shots, start, name, onClose }: { shots: Shot[]; start: number; name: string; onClose: (at: number) => void }) {
  const x = useX();
  const m = x.market;
  const rtl = useContext(I18n).locale === 'he';
  const [i, setI] = useState(start);
  const [v, setV] = useState({ s: 1, x: 0, y: 0 });
  const live = useRef(v);
  live.current = v;
  const ref = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const g = useRef({ dist: 0, s: 1, x: 0, y: 0, px: 0, py: 0, moved: 0, t: 0, lastTap: 0 });
  useModal(ref, () => onClose(i));

  const fit = (s: number, px: number, py: number) => {
    const r = surface.current?.getBoundingClientRect();
    const mx = r ? ((s - 1) * r.width) / 2 : 0, my = r ? ((s - 1) * r.height) / 2 : 0;
    return { s, x: clamp(px, -mx, mx), y: clamp(py, -my, my) };
  };
  const zoomTo = (s: number) => setV((o) => { const n = clamp(s, 1, MAX); return n === 1 ? { s: 1, x: 0, y: 0 } : fit(n, (o.x / o.s) * n, (o.y / o.s) * n); });
  const go = (d: number) => { setI((o) => clamp(o + d, 0, shots.length - 1)); setV({ s: 1, x: 0, y: 0 }); };

  const down = (e: React.PointerEvent) => {
    surface.current?.setPointerCapture(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    const o = live.current;
    g.current = { ...g.current, s: o.s, x: o.x, y: o.y, px: e.clientX, py: e.clientY, moved: 0, t: Date.now(), dist: p.length === 2 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
  };
  const move = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const p = [...pts.current.values()];
    const s = g.current;
    if (p.length >= 2 && s.dist > 0) {
      const k = Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) / s.dist;
      const n = clamp(s.s * k, 1, MAX);
      s.moved = 99;
      setV(n === 1 ? { s: 1, x: 0, y: 0 } : fit(n, (s.x / s.s) * n, (s.y / s.s) * n));
    } else if (p.length === 1) {
      const dx = e.clientX - s.px, dy = e.clientY - s.py;
      s.moved = Math.max(s.moved, Math.hypot(dx, dy));
      if (s.s > 1) setV(fit(s.s, s.x + dx, s.y + dy));
    }
  };
  const up = (e: React.PointerEvent) => {
    if (!pts.current.has(e.pointerId)) return;
    pts.current.delete(e.pointerId);
    const s = g.current;
    if (pts.current.size > 0) { // one finger of a pinch lifted: the other continues as a drag from here
      const [rest] = [...pts.current.values()];
      const o = live.current;
      g.current = { ...s, s: o.s, x: o.x, y: o.y, px: rest.x, py: rest.y, dist: 0, moved: 99 };
      return;
    }
    const dx = e.clientX - s.px, dy = e.clientY - s.py;
    if (s.moved < 8 && Date.now() - s.t < 350) {
      // a tap: the second one within a moment toggles the zoom
      if (Date.now() - s.lastTap < 320) { s.lastTap = 0; setV((o) => (o.s > 1 ? { s: 1, x: 0, y: 0 } : { s: 2.5, x: 0, y: 0 })); } else s.lastTap = Date.now();
    } else if (s.s === 1 && live.current.s === 1 && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      go((dx < 0 ? 1 : -1) * (rtl ? -1 : 1)); // the next photo lies in the reading direction
    }
  };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomTo(live.current.s + 0.75); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomTo(live.current.s - 0.75); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); go(rtl ? 1 : -1); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); go(rtl ? -1 : 1); }
  };
  const shot = shots[i];
  return (
    <div ref={ref} className="zoom" role="dialog" aria-modal="true" aria-label={fill(m.zoomTitle, { name })} tabIndex={-1} onKeyDown={key}>
      <div className="zoomtop">
        <button type="button" className="zbtn" aria-label={x.shell.close} data-autofocus="" onClick={() => onClose(i)}>
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
        <p className="grow" aria-live="polite"><b>{shot.label}</b> <span className="kar" dir="ltr">{fill(m.counter, { i: i + 1, n: shots.length })}</span></p>
        <button type="button" className="zbtn" aria-label={m.zoomOut} disabled={v.s <= 1} onClick={() => zoomTo(v.s - 0.75)}><span aria-hidden>−</span></button>
        <button type="button" className="zbtn" aria-label={m.zoomIn} disabled={v.s >= MAX} onClick={() => zoomTo(v.s + 0.75)}><span aria-hidden>+</span></button>
      </div>
      <div ref={surface} className={`zoomsurface ${v.s > 1 ? 'in' : ''}`} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onWheel={(e) => zoomTo(live.current.s * (e.deltaY < 0 ? 1.2 : 1 / 1.2))}>
        {shot.url && <img key={shot.angle} src={shot.url} alt={fill(m.photoAlt, { angle: shot.label, name })} draggable={false} style={{ transform: `translate(${v.x}px, ${v.y}px) scale(${v.s})` }} />}
      </div>
      <div className="zoombot">
        <button type="button" className="zbtn" aria-label={m.prev} disabled={i === 0} onClick={() => go(-1)}><Arrow /></button>
        <p className="grow small">{m.zoomHint}</p>
        <button type="button" className="zbtn" aria-label={m.next} disabled={i === shots.length - 1} onClick={() => go(1)}><Arrow flip /></button>
      </div>
    </div>
  );
}

/** A horizontal strip that snaps to one photo at a time; the first angle comes first in the reading direction. */
export function Gallery({ shots, name, shape = null }: { shots: Shot[]; name: string; shape?: ViewerProps['shape'] }) {
  const x = useX();
  const m = x.market;
  const rtl = useContext(I18n).locale === 'he';
  const strip = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const [zoom, setZoom] = useState<number | null>(null);
  const withPhoto = shots.filter((s) => s.url);
  // "תצוגת 360°" is offered only when all five angles exist. Its code and textures are fetched when it is opened,
  // and whenever it cannot be shown the original photos take its place with a short explanation.
  const complete = shots.length === 5 && withPhoto.length === 5;
  const [mode, setMode] = useState<'photos' | '3d'>('photos');
  const [Viewer, setViewer] = useState<ComponentType<ViewerProps> | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const unavailable = (reason: string) => { setMode('photos'); setFallback(reason.startsWith('front_') || reason === 'failed' ? m.v3.failPhotos : reason === 'photo_load_failed' ? m.v3.failLoad : reason === 'context_lost' ? m.v3.failLost : m.v3.failDevice); };
  const open3d = () => {
    setFallback(null); setMode('3d');
    if (!Viewer) import('../racket3d/Viewer').then((mod) => setViewer(() => mod.default)).catch(() => unavailable('photo_load_failed'));
  };
  useEffect(() => { if (!complete && mode === '3d') setMode('photos'); }, [complete]);
  const scrollTo = (n: number, smooth = true) => {
    const el = strip.current;
    if (!el) return;
    const k = clamp(n, 0, shots.length - 1);
    el.scrollTo({ left: (rtl ? -1 : 1) * k * el.clientWidth, behavior: smooth ? 'smooth' : 'auto' });
  };
  const onScroll = () => { const el = strip.current; if (el && el.clientWidth) setI(clamp(Math.round(Math.abs(el.scrollLeft) / el.clientWidth), 0, shots.length - 1)); };
  // a new width (rotation, resize) keeps the same photo in view
  useEffect(() => { const f = () => scrollTo(i, false); addEventListener('resize', f); return () => removeEventListener('resize', f); });
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); scrollTo(i + (rtl ? 1 : -1)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); scrollTo(i + (rtl ? -1 : 1)); }
  };
  return (
    <section className="gal" aria-label={m.gallery}>
      {complete && (
        <div className="galmodes" role="group" aria-label={m.v3.modes}>
          <button type="button" className={`galmode ${mode === 'photos' ? 'on' : ''}`} aria-pressed={mode === 'photos'} onClick={() => setMode('photos')}>{m.v3.photos}</button>
          <button type="button" className={`galmode ${mode === '3d' ? 'on' : ''}`} aria-pressed={mode === '3d'} onClick={open3d}>{m.v3.view360}</button>
        </div>
      )}
      {fallback && mode === 'photos' && <p className="notice" role="status">{fallback}</p>}
      {mode === '3d' && complete && (
        Viewer
          ? <Viewer urls={Object.fromEntries(shots.map((s) => [s.angle, s.url])) as ViewerProps['urls']} shape={shape} reduceMotion={reduceMotion() || matchMedia('(prefers-reduced-motion: reduce)').matches}
              s={{ ...m.v3, angles: m.angles }} onOpenPhoto={(a) => setZoom(withPhoto.findIndex((s) => s.angle === a))} onUnavailable={unavailable} />
          : <div className="v3"><div className="v3stage"><p className="v3wait" role="status">{m.v3.loading}</p></div></div>
      )}
      <div className={mode === 'photos' ? 'galphotos' : 'galphotos off'} hidden={mode !== 'photos'}>
      <div ref={strip} className="galstrip" tabIndex={0} role="group" aria-label={`${m.gallery}, ${fill(m.counter, { i: i + 1, n: shots.length })}`} onScroll={onScroll} onKeyDown={key}>
        {shots.map((s) => (
          <div key={s.angle} className="galslide">
            {s.url ? (
              <button type="button" className="galpic" aria-label={fill(m.openZoom, { angle: s.label })} onClick={() => setZoom(withPhoto.indexOf(s))}>
                <img src={s.url} alt={fill(m.photoAlt, { angle: s.label, name })} loading={s === shots[0] ? 'eager' : 'lazy'} draggable={false} />
              </button>
            ) : <div className="galpic none"><span>{m.photoMissing}</span></div>}
            <span className="galcap">{s.label}</span>
          </div>
        ))}
      </div>
      <div className="galnav">
        <button type="button" className="btn tap" aria-label={m.prev} disabled={i === 0} onClick={() => scrollTo(i - 1)}><Arrow /></button>
        <p className="grow center" aria-live="polite"><b>{shots[i].label}</b> <span className="kar" dir="ltr">{fill(m.counter, { i: i + 1, n: shots.length })}</span></p>
        <button type="button" className="btn tap" aria-label={m.next} disabled={i === shots.length - 1} onClick={() => scrollTo(i + 1)}><Arrow flip /></button>
      </div>
      </div>
      {zoom !== null && withPhoto.length > 0 && (
        <Zoom shots={withPhoto} start={Math.max(0, zoom)} name={name} onClose={(at) => { setZoom(null); const n = shots.indexOf(withPhoto[at]); if (n >= 0) scrollTo(n, false); }} />
      )}
    </section>
  );
}
