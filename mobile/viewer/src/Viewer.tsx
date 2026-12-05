// "תצוגת 360°": an approximate racket built from the listing's five photos. Loaded only when a buyer opens it.
// One finger (or the mouse) turns and tilts, two fingers zoom and move, the arrow keys and + / - do the same.
// It draws only when something changes, and frees the graphics context when it is closed.
import { useEffect, useRef, useState } from 'react';
import { buildMesh, clampView, HOME, MAX_ZOOM, PRESET, presetAt, type Angle, type View } from './model';
import { createRenderer, type Renderer } from './gl';
import { prepare, PreviewUnavailable, type Prepared } from './prepare';

export interface ViewerStrings {
  title: string; loading: string; approx: string; checkPhotos: string; hatch: string; outlineGeneric: string; gripHidden: string; unmapped: string;
  canvasLabel: string; hint: string; hintMouse: string; reset: string; zoomIn: string; zoomOut: string; views: string; openSource: string; angles: Record<Angle, string>;
}
export interface ViewerProps {
  urls: Record<Angle, string>;
  shape: 'round' | 'teardrop' | 'diamond' | 'unknown' | null;
  s: ViewerStrings;
  reduceMotion: boolean;
  onOpenPhoto: (a: Angle) => void;
  /** The preview cannot be shown (no WebGL, a photo did not load, the racket could not be found in the front photo). */
  onUnavailable: (reason: string) => void;
}

const ORDER: Angle[] = ['front', 'back', 'right', 'left', 'top'];
const fillIn = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_, k) => v[k] ?? '');

export default function Viewer({ urls, shape, s, reduceMotion, onOpenPhoto, onUnavailable }: ViewerProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderer = useRef<Renderer | null>(null);
  const view = useRef<View>({ ...HOME });
  const frame = useRef(0);
  const anim = useRef(0);
  const visible = useRef(true);
  const [ready, setReady] = useState<Prepared | null>(null);
  const [at, setAt] = useState<Angle | null>('front');
  const [zoom, setZoom] = useState(1);
  const key = ORDER.map((a) => urls[a]).join('|'); // a replaced photo has a new address: the preview is rebuilt from it

  const paint = () => {
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => { frame.current = 0; if (visible.current) renderer.current?.draw(view.current); });
  };
  const set = (v: View) => { view.current = clampView(v); setAt(presetAt(view.current)); setZoom(view.current.zoom); paint(); };
  const stop = () => { if (anim.current) { cancelAnimationFrame(anim.current); anim.current = 0; } };
  const glide = (to: View) => {
    stop();
    const from = view.current, target = clampView(to);
    // the short way round
    const dyaw = Math.atan2(Math.sin(target.yaw - from.yaw), Math.cos(target.yaw - from.yaw));
    if (reduceMotion) { set({ ...target, yaw: from.yaw + dyaw }); return; }
    const t0 = performance.now(), ms = 320;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 3);
      set({ yaw: from.yaw + dyaw * e, pitch: from.pitch + (target.pitch - from.pitch) * e, zoom: from.zoom + (target.zoom - from.zoom) * e, panX: from.panX + (target.panX - from.panX) * e, panY: from.panY + (target.panY - from.panY) * e });
      anim.current = k < 1 ? requestAnimationFrame(step) : 0;
    };
    anim.current = requestAnimationFrame(step);
  };

  // read the photos, build the model, start the renderer; undo all of it when closed or when a photo changes
  useEffect(() => {
    let live = true;
    setReady(null);
    view.current = { ...HOME };
    prepare(urls, shape).then((p) => {
      if (!live || !canvas.current) return;
      try {
        renderer.current = createRenderer(canvas.current, buildMesh(p.profile), p.textures, () => onUnavailable('context_lost'));
      } catch (e) { onUnavailable(e instanceof Error ? e.message : 'no_webgl'); return; }
      setReady(p); setAt('front'); setZoom(1);
      paint();
    }).catch((e) => { if (live) onUnavailable(e instanceof PreviewUnavailable ? e.reason : 'failed'); });
    return () => { live = false; stop(); if (frame.current) { cancelAnimationFrame(frame.current); frame.current = 0; } renderer.current?.dispose(); renderer.current = null; };
  }, [key, shape]);

  // nothing is drawn while the viewer is scrolled out of sight; it is redrawn when it comes back or changes size
  useEffect(() => {
    const el = canvas.current; if (!el) return;
    const io = typeof IntersectionObserver !== 'undefined' ? new IntersectionObserver((es) => { visible.current = es[0]?.isIntersecting ?? true; if (visible.current) paint(); else stop(); }) : null;
    io?.observe(el);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => paint()) : null;
    ro?.observe(el);
    return () => { io?.disconnect(); ro?.disconnect(); };
  }, []);

  // ---- gestures ------------------------------------------------------------------------------------------------
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number; cx: number; cy: number; panX: number; panY: number } | null>(null);
  const down = (e: React.PointerEvent) => {
    if (!ready) return;
    stop();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.current.size === 2) {
      const [a, b] = [...pts.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: view.current.zoom, cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2, panX: view.current.panX, panY: view.current.panY };
    }
  };
  const move = (e: React.PointerEvent) => {
    const p = pts.current.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const size = Math.max(1, Math.min(canvas.current?.clientWidth ?? 1, canvas.current?.clientHeight ?? 1));
    if (pts.current.size === 1) {
      // a full swipe across the viewer is a bit more than half a turn; the turn slows down when zoomed in
      const k = (Math.PI * 1.2) / size / Math.sqrt(view.current.zoom);
      set({ ...view.current, yaw: view.current.yaw + dx * k, pitch: view.current.pitch + dy * k });
    } else if (pts.current.size === 2 && pinch.current) {
      const [a, b] = [...pts.current.values()], g = pinch.current;
      const z = Math.min(MAX_ZOOM, Math.max(1, g.zoom * (Math.hypot(a.x - b.x, a.y - b.y) / Math.max(1, g.dist))));
      const unit = 1.16 / size / z; // screen pixels to model units at this zoom
      set({ ...view.current, zoom: z, panX: g.panX + ((a.x + b.x) / 2 - g.cx) * unit, panY: g.panY - ((a.y + b.y) / 2 - g.cy) * unit });
    }
  };
  const up = (e: React.PointerEvent) => { pts.current.delete(e.pointerId); if (pts.current.size < 2) pinch.current = null; };
  const keys = (e: React.KeyboardEvent) => {
    const v = view.current, step = Math.PI / 12;
    const to: View | null =
      e.key === 'ArrowLeft' ? { ...v, yaw: v.yaw - step } : e.key === 'ArrowRight' ? { ...v, yaw: v.yaw + step }
      : e.key === 'ArrowUp' ? { ...v, pitch: v.pitch - step } : e.key === 'ArrowDown' ? { ...v, pitch: v.pitch + step }
      : e.key === '+' || e.key === '=' ? { ...v, zoom: v.zoom * 1.3 } : e.key === '-' || e.key === '_' ? { ...v, zoom: v.zoom / 1.3 }
      : e.key === 'Home' || e.key === '0' ? { ...HOME } : null;
    if (to) { e.preventDefault(); stop(); set(to.zoom <= 1.001 ? { ...to, panX: 0, panY: 0 } : to); }
  };
  const zoomBy = (f: number) => { const z = Math.min(MAX_ZOOM, Math.max(1, view.current.zoom * f)); glide({ ...view.current, zoom: z, ...(z <= 1.001 ? { panX: 0, panY: 0 } : {}) }); };
  const moved = at !== 'front' || zoom > 1.001 || Math.abs(view.current.panX) + Math.abs(view.current.panY) > 0.001;

  return (
    <div className="v3">
      <div className="v3stage">
        <canvas ref={canvas} className="v3canvas" tabIndex={0} role="application" aria-label={s.canvasLabel} aria-busy={!ready}
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={keys} />
        <p className="v3tag">{s.approx}</p>
        {!ready && <p className="v3wait" role="status">{s.loading}</p>}
        {ready && (
          <div className="v3tools">
            <button type="button" className="v3btn" aria-label={s.zoomOut} disabled={zoom <= 1.001} onClick={() => zoomBy(1 / 1.5)}><span aria-hidden>−</span></button>
            <button type="button" className="v3btn" aria-label={s.zoomIn} disabled={zoom >= MAX_ZOOM - 0.001} onClick={() => zoomBy(1.5)}><span aria-hidden>+</span></button>
            <button type="button" className="v3btn wide" disabled={!moved} onClick={() => glide({ ...HOME })}>{s.reset}</button>
          </div>
        )}
      </div>
      {ready && (
        <>
          <div className="v3views" role="group" aria-label={s.views}>
            {ORDER.map((a) => (
              <button key={a} type="button" className={`chip ${at === a ? 'on' : ''}`} aria-pressed={at === a} onClick={() => glide({ ...view.current, ...PRESET[a], zoom: 1, panX: 0, panY: 0 })}>{s.angles[a]}</button>
            ))}
          </div>
          {at && <button type="button" className="btn tap" onClick={() => onOpenPhoto(at)}>{fillIn(s.openSource, { angle: s.angles[at] })}</button>}
          <p className="small muted">{s.hint} {s.hintMouse}</p>
          <ul className="v3notes small">
            <li><b>{s.checkPhotos}</b></li>
            <li><span className="v3hatch" aria-hidden /> {s.hatch}</li>
            {ready.outline === 'generic' && <li>{s.outlineGeneric}</li>}
            {ready.gripHidden && <li>{s.gripHidden}</li>}
            {ready.unmapped.length > 0 && <li>{fillIn(s.unmapped, { list: ready.unmapped.map((a) => s.angles[a]).join(', ') })}</li>}
          </ul>
        </>
      )}
    </div>
  );
}
