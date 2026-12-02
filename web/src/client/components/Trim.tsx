import { useEffect, useRef, useState } from 'react';
import { clock, fill } from '../i18n';
import { useX } from '../strings';

export const CLIP_MIN_S = 2;
export const CLIP_MAX_S = 60;
export interface Range { start: number; end: number }
export const rangeProblem = (r: Range): 'long' | 'short' | null => (r.end - r.start > CLIP_MAX_S + 0.05 ? 'long' : r.end - r.start < CLIP_MIN_S ? 'short' : null);

/** Video preview with start and end controls sized for thumbs. The preview never plays past the chosen end. */
export function Trim({ src, value, onChange, initial }: { src: string; value: Range; onChange: (r: Range) => void; initial?: Range }) {
  const x = useX();
  const ref = useRef<HTMLVideoElement>(null);
  const [dur, setDur] = useState(0);
  const [stopAt, setStopAt] = useState<number | null>(null);
  const round = (n: number) => Math.round(n * 10) / 10;
  useEffect(() => { setDur(0); }, [src]);
  const onMeta = () => {
    const d = ref.current?.duration ?? 0;
    if (!isFinite(d) || d <= 0) return;
    setDur(d);
    const st = Math.min(initial?.start ?? 0, Math.max(0, d - CLIP_MIN_S));
    onChange({ start: round(st), end: round(Math.min(d, initial?.end ?? st + Math.min(15, d))) });
    if (ref.current && st > 0) ref.current.currentTime = st;
  };
  const set = (r: Partial<Range>, seek?: number) => {
    const next = { ...value, ...r };
    if (r.start !== undefined && next.end <= next.start) next.end = Math.min(dur, next.start + CLIP_MIN_S);
    if (r.end !== undefined && next.end <= next.start) next.start = Math.max(0, next.end - CLIP_MIN_S);
    onChange({ start: round(next.start), end: round(next.end) });
    if (seek !== undefined && ref.current) ref.current.currentTime = seek;
  };
  const playSel = () => {
    const v = ref.current;
    if (!v) return;
    v.currentTime = value.start;
    setStopAt(value.end);
    v.play().catch(() => undefined);
  };
  const onTime = () => {
    const v = ref.current;
    if (v && stopAt !== null && v.currentTime >= stopAt) { v.pause(); setStopAt(null); }
  };
  const now = () => ref.current?.currentTime ?? 0;
  const prob = rangeProblem(value);
  const len = Math.max(0, value.end - value.start);
  return (
    <div className="trim stack tight">
      <video ref={ref} src={src} controls playsInline preload="metadata" onLoadedMetadata={onMeta} onTimeUpdate={onTime} />
      {dur > 0 && (
        <>
          <div className="trimbar" aria-hidden>
            <i style={{ insetInlineStart: `${(value.start / dur) * 100}%`, inlineSize: `${(len / dur) * 100}%` }} />
          </div>
          <label className="field"><span>{x.compose.start} <b dir="ltr">{clock(value.start)}</b></span>
            <input type="range" dir="ltr" min={0} max={dur} step={0.1} value={value.start} onChange={(e) => set({ start: Number(e.target.value) }, Number(e.target.value))} />
          </label>
          <label className="field"><span>{x.compose.end} <b dir="ltr">{clock(value.end)}</b></span>
            <input type="range" dir="ltr" min={0} max={dur} step={0.1} value={value.end} onChange={(e) => set({ end: Number(e.target.value) }, Number(e.target.value))} />
          </label>
          <div className="row">
            <button type="button" className="btn small grow" onClick={() => set({ start: now() })}>{x.compose.setStart}</button>
            <button type="button" className="btn small grow" onClick={() => set({ end: now() })}>{x.compose.setEnd}</button>
            <button type="button" className="btn small grow" onClick={playSel}>{x.compose.playSel}</button>
          </div>
          <p className={`small ${prob ? 'notice error' : 'muted'}`} role={prob ? 'alert' : undefined}>
            {prob === 'long' ? fill(x.compose.tooLong, { max: CLIP_MAX_S }) : prob === 'short' ? fill(x.compose.tooShort, { min: CLIP_MIN_S }) : fill(x.compose.length, { n: len.toFixed(1) })}
          </p>
        </>
      )}
    </div>
  );
}
