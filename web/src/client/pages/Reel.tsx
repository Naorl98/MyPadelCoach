// "סרטון התדמית שלי": the section on the profile, the player other members see, and the editor.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, MyReel, ProfileReel, ReelCand, ReelSeg, ReelSource, ReelVideo } from '../api';
import { fill, useT } from '../i18n';
import { errText, useMe } from '../me';
import { useX } from '../strings';
import { uploadReelFile } from '../uploader';

const MAX_UPLOAD = 300 * 1024 * 1024;
const clock = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;
const round = (n: number) => Math.round(n * 100) / 100;
const sameEdit = (a: ReelSeg[] | null, b: ReelSeg[] | null) => JSON.stringify((a ?? []).map((g) => [g.sourceId, round(g.start), round(g.end)])) === JSON.stringify((b ?? []).map((g) => [g.sourceId, round(g.start), round(g.end)]));

/** A vertical poster with a play button; the video is requested only when the member presses play. */
export function ReelPlayer({ videoUrl, posterUrl, label, small }: { videoUrl: string; posterUrl: string; label: string; small?: boolean }) {
  const [playing, setPlaying] = useState(false);
  useEffect(() => setPlaying(false), [videoUrl]);
  return (
    <div className={`reelbox ${small ? 'sm' : ''}`}>
      {playing
        ? <video src={videoUrl} poster={posterUrl} controls autoPlay playsInline aria-label={label} />
        : (
          <button type="button" className="reelposter" onClick={() => setPlaying(true)} aria-label={label}>
            <img src={posterUrl} alt="" />
            <span className="playbtn" aria-hidden><svg viewBox="0 0 24 24" width="26" height="26"><path d="M8 5.5v13l11-6.5z" fill="currentColor" /></svg></span>
          </button>
        )}
    </div>
  );
}

/** On another member's profile: their published reel, if this viewer may watch it. */
export function ProfileReelCard({ reel, name }: { reel: ProfileReel; name: string }) {
  const x = useX();
  return (
    <section className="reelcard" aria-label={fill(x.reel.of, { name })}>
      <ReelPlayer videoUrl={reel.videoUrl} posterUrl={reel.posterUrl} label={fill(x.reel.of, { name })} small />
    </section>
  );
}

/** On the member's own profile. */
export function MyReelSection() {
  const x = useX();
  const r = x.reel;
  const [reel, setReel] = useState<MyReel | null | undefined>(undefined);
  useEffect(() => { api.reel().then((d) => setReel(d.reel)).catch(() => setReel(null)); }, []);
  if (reel === undefined) return null;
  const started = !!reel && (reel.status !== 'empty' || !!reel.draft || !!reel.published || reel.sources.length > 0);
  return (
    <section className="card stack" aria-labelledby="myreel-h">
      <h2 id="myreel-h">{r.title}</h2>
      {!started && <><p className="muted">{r.lede}</p><a className="btn primary start" href="#/profile/reel">{r.create}</a></>}
      {started && reel && (
        <div className="reelrow">
          {reel.published
            ? <ReelPlayer videoUrl={reel.published.videoUrl} posterUrl={reel.published.posterUrl} label={r.play} small />
            : reel.draft ? <ReelPlayer videoUrl={reel.draft.videoUrl} posterUrl={reel.draft.posterUrl} label={r.play} small /> : null}
          <div className="stack tight grow">
            {reel.published ? <span className="pill m-ok start">{r.published}</span> : <span className="pill quiet start">{r.draft}</span>}
            {reel.status !== 'empty' && !(reel.status === 'ready' && reel.draft?.published) && <span className={`pill start ${reel.status === 'failed' ? 's-failed' : reel.status === 'ready' ? '' : 's-uploading'}`} role="status">{r.status[reel.status]}</span>}
            <a className="btn start" href="#/profile/reel">{r.manage}</a>
          </div>
        </div>
      )}
    </section>
  );
}

function useVisiblePoll(fn: () => void, ms: number, on: boolean) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!on) return;
    let timer: number | undefined;
    const stop = () => { if (timer !== undefined) { clearInterval(timer); timer = undefined; } };
    const start = () => { stop(); if (document.visibilityState === 'visible') timer = window.setInterval(() => ref.current(), ms); };
    start();
    document.addEventListener('visibilitychange', start);
    return () => { stop(); document.removeEventListener('visibilitychange', start); };
  }, [ms, on]);
}

/** After the owner's own edit the server keeps only the times. Whether an excerpt rests on an unconfirmed guess is read back from the suggestion it overlaps. */
function marked(g: ReelSeg, src: ReelSource | undefined): ReelSeg {
  if (g.why && g.why !== 'chosen') return g;
  const c = src?.candidates.find((k) => Math.min(k.end, g.end) - Math.max(k.start, g.start) >= 0.5 * (g.end - g.start));
  return c ? { ...g, uncertain: c.uncertain, why: c.why } : g;
}

/** Excerpts that can still be offered: suggested by the analysis or the renderer, not overlapping one already in the edit. */
function offers(sources: ReelSource[], segs: ReelSeg[], skip: number | null, maxSeg: number): { source: ReelSource; c: ReelCand }[] {
  const out: { source: ReelSource; c: ReelCand }[] = [];
  for (const source of sources) {
    for (const raw of source.candidates) {
      const c = raw.end - raw.start > maxSeg ? { ...raw, start: round(raw.end - maxSeg) } : raw;
      const clash = segs.some((g, i) => i !== skip && g.sourceId === source.id && Math.min(g.end, c.end) - Math.max(g.start, c.start) > 0.25);
      if (!clash) out.push({ source, c });
    }
  }
  return out.sort((a, b) => b.c.score - a.c.score);
}

/** #/profile/reel */
export function ReelEditor() {
  const t = useT();
  const x = useX();
  const r = x.reel;
  const { me } = useMe();
  const [reel, setReel] = useState<MyReel | null | undefined>(undefined);
  const [segs, setSegs] = useState<ReelSeg[] | null>(null);
  const [mute, setMute] = useState(false);
  const [videos, setVideos] = useState<ReelVideo[] | null>(null);
  const [picker, setPicker] = useState(false);
  const [choose, setChoose] = useState<number | 'add' | null>(null);
  const [up, setUp] = useState<{ pct: number; abort: AbortController } | null>(null);
  const [rights, setRights] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const dirtyRef = useRef(false);

  /** Take the server's state; the member's unsaved edit is kept while they are still working on it. */
  const take = useCallback((next: MyReel | null, reset = false) => {
    setReel(next);
    if (reset || !dirtyRef.current) { setSegs(next?.segments ?? null); setMute(!!next?.mute); dirtyRef.current = false; }
  }, []);
  const load = useCallback(() => api.reel().then((d) => take(d.reel)).catch(() => undefined), [take]);
  useEffect(() => { if (me?.registered) load(); }, [me?.registered, load]);
  const working = reel?.status === 'queued' || reel?.status === 'rendering';
  useVisiblePoll(load, 4000, !!working);

  if (!me || reel === undefined) return <p className="muted">{t.loading}</p>;
  const fail = (e: unknown) => setErr(errText(e, r.errors, t.errors));
  const run = async (f: () => Promise<{ reel: MyReel }>, reset = false) => {
    setBusy(true); setErr('');
    try { take((await f()).reel, reset); } catch (e) { fail(e); }
    setBusy(false);
  };
  const edit = (next: ReelSeg[]) => { dirtyRef.current = true; setSegs(next); setChoose(null); };
  const sources = reel?.sources ?? [];
  const limits = reel?.limits;
  const srcOf = (id: string) => sources.find((s) => s.id === id);
  const dirty = !!reel && (!sameEdit(segs, reel.segments) || mute !== reel.mute);
  const total = (segs ?? []).reduce((n, g) => n + g.end - g.start, 0);
  const draft = reel?.draft ?? null;
  const canAdd = sources.length < (limits?.maxSources ?? 8) && !working && !up;

  const openPicker = async () => {
    setPicker(!picker);
    if (!videos) api.reelVideos().then((d) => setVideos(d.videos)).catch(fail);
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setErr('');
    if (f.size > MAX_UPLOAD) { setErr(r.errors.file_too_large); return; }
    const abort = new AbortController();
    setUp({ pct: 0, abort });
    let id: string | null = null;
    try {
      const s = await api.reelUploadStart(f.name, f.size, f.type || 'video/mp4');
      id = s.id;
      await uploadReelFile(f, s.id, s.partSize, (sent) => setUp({ pct: Math.round((sent / f.size) * 100), abort }), abort.signal);
      await api.reelUploadComplete(s.id);
    } catch (e) {
      if (id) await api.reelRemoveSource(id).catch(() => undefined);
      if (!abort.signal.aborted) fail(e);
    }
    setUp(null);
    if (fileRef.current) fileRef.current.value = '';
    await load();
  };
  const trim = (i: number, edge: 'start' | 'end', by: number) => {
    if (!segs || !limits) return;
    const g = segs[i];
    const dur = srcOf(g.sourceId)?.duration ?? null;
    const next = { ...g, [edge]: round(Math.max(0, g[edge] + by)) };
    if (dur !== null && next.end > dur) next.end = round(dur);
    const len = next.end - next.start;
    if (len < limits.minSeg || len > limits.maxSeg) return;
    edit(segs.map((k, j) => (j === i ? next : k)));
  };
  const move = (i: number, by: number) => {
    if (!segs || i + by < 0 || i + by >= segs.length) return;
    const next = [...segs];
    [next[i], next[i + by]] = [next[i + by], next[i]];
    edit(next);
  };
  const pick = (o: { source: ReelSource; c: ReelCand }) => {
    const g: ReelSeg = { sourceId: o.source.id, start: o.c.start, end: o.c.end, uncertain: o.c.uncertain, why: o.c.why };
    if (choose === 'add') edit([...(segs ?? []), g]);
    else if (typeof choose === 'number' && segs) edit(segs.map((k, j) => (j === choose ? g : k)));
  };
  const options = choose !== null && limits ? offers(sources, segs ?? [], typeof choose === 'number' ? choose : null, limits.maxSeg) : [];
  const failedText = reel?.status === 'failed' ? r.errors[reel.statusDetail ?? ''] ?? r.errors.render_failed : '';

  return (
    <>
      <h1>{r.title}</h1>
      <p className="muted">{r.lede}</p>
      {err && <p className="notice error" role="alert">{err}</p>}

      {reel?.published && (
        <section className="card stack" aria-label={r.published}>
          <div className="reelrow">
            {!draft?.published && <ReelPlayer videoUrl={reel.published.videoUrl} posterUrl={reel.published.posterUrl} label={r.play} small />}
            <div className="stack tight grow">
              <span className="pill m-ok start">{r.published}</span>
              {draft?.published && <p className="muted small">{r.thisIsPublished}</p>}
              <button className="btn small danger start" disabled={busy} onClick={() => { if (confirm(r.unpublishConfirm)) run(api.reelUnpublish); }}>{r.unpublish}</button>
            </div>
          </div>
        </section>
      )}

      <section className="card stack" aria-labelledby="reel-src-h">
        <h2 id="reel-src-h">{r.sources}</h2>
        <p className="muted small">{fill(r.sourcesHint, { n: limits?.maxSources ?? 8 })}</p>
        {!sources.length && !up && <p className="notice">{r.noSources}</p>}
        <ul className="clist tightlist">
          {sources.map((s) => (
            <li key={s.id} className="row between">
              <span className="grow"><b dir="auto">{s.title}</b> <span className="pill quiet">{s.kind === 'video' ? r.analysed : r.uploaded}</span>
                {s.duration !== null && <small className="muted" dir="ltr"> {clock(s.duration)}</small>}
                {s.kind === 'video' && s.identified === false && <small className="muted block">{r.notIdentified}</small>}</span>
              <button className="btn small" disabled={busy || !!working} onClick={() => run(() => api.reelRemoveSource(s.id))}>{r.remove}</button>
            </li>
          ))}
        </ul>
        {up && <p className="notice" role="status">{fill(r.uploading, { pct: up.pct })} <button className="btn small" onClick={() => up.abort.abort()}>{r.cancelUpload}</button></p>}
        <div className="row">
          <button className="btn" disabled={!canAdd} aria-expanded={picker} onClick={openPicker}>{r.pickAnalysed}</button>
          <button className="btn" disabled={!canAdd} onClick={() => fileRef.current?.click()}>{r.upload}</button>
          <input ref={fileRef} type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        </div>
        {picker && (
          videos === null ? <p className="muted">{t.loading}</p> : !videos.length ? <p className="muted">{r.noVideos}</p> : (
            <ul className="clist tightlist">
              {videos.map((v) => {
                const has = sources.some((s) => s.videoId === v.id);
                return (
                  <li key={v.id} className="row between">
                    <span className="grow"><span dir="auto">{v.title}</span>{v.duration !== null && <small className="muted" dir="ltr"> {clock(v.duration)}</small>}</span>
                    {has ? <span className="pill quiet">{r.added}</span> : <button className="btn small primary" disabled={busy || !canAdd} onClick={() => run(() => api.reelAddVideos([v.id]))}>{r.add}</button>}
                  </li>
                );
              })}
            </ul>
          )
        )}
      </section>

      {working && <section className="card stack" role="status"><b>{r.status[reel!.status]}</b><div className="bar indeterminate" aria-hidden><div /></div><p className="muted small">{r.working}</p>{reel!.published && <p className="muted small">{r.replaceHint}</p>}</section>}
      {reel?.status === 'failed' && (
        <section className="card stack">
          <p className="notice error" role="alert">{r.status.failed}: {failedText}</p>
          {(draft || reel.published) && <p className="muted small">{r.failedKeep}</p>}
          <button className="btn primary start" disabled={busy} onClick={() => run(api.reelRetry)}>{r.retry}</button>
        </section>
      )}
      {reel && !working && !segs && !draft && sources.some((s) => s.status === 'ready') && (
        <section className="card stack">
          <p className="muted">{r.autoHint}</p>
          <button className="btn primary big" disabled={busy || !!up} onClick={() => run(() => api.reelRender({ auto: true }), true)}>{r.auto}</button>
        </section>
      )}

      {draft && (
        <section className="card stack" aria-labelledby="reel-draft-h">
          <h2 id="reel-draft-h">{r.draft}</h2>
          <div className="reelrow">
            <ReelPlayer key={draft.token} videoUrl={draft.videoUrl} posterUrl={draft.posterUrl} label={r.draft} />
            <div className="stack tight grow">
              <p className="muted small">{r.draftHint}</p>
              {draft.duration !== null && <p className="small" dir="ltr">{clock(draft.duration)}</p>}
              {(draft.stale || dirty) && <p className="notice" role="status">{dirty ? r.unsaved : r.stale}</p>}
            </div>
          </div>
        </section>
      )}

      {reel && segs && limits && (
        <section className="card stack" aria-labelledby="reel-seg-h">
          <h2 id="reel-seg-h">{r.excerpts}</h2>
          <ol className="seglist">
            {segs.map((g0, i) => {
              const src = srcOf(g0.sourceId);
              const g = marked(g0, src);
              return (
                <li key={`${g.sourceId}:${i}`} className="segrow">
                  <div className="row between">
                    <b>{fill(r.excerptN, { n: i + 1 })}</b>
                    <span className="row">
                      {g.uncertain && <span className="pill k-context" title={r.uncertainHint}>{r.uncertain}</span>}
                      <span className="small" dir="ltr">{clock(g.start)} – {clock(g.end)}</span>
                    </span>
                  </div>
                  <p className="muted small" dir="auto">{fill(r.from, { title: src?.title ?? '' })}{g.why && r.why[g.why] ? ` · ${r.why[g.why]}` : ''} · {fill(r.seconds, { n: (g.end - g.start).toFixed(1) })}</p>
                  {g.uncertain && <p className="muted small">{r.uncertainHint}</p>}
                  <div className="trims" dir="ltr">
                    <span className="trim"><button className="btn small" aria-label={`${r.start}: ${r.earlier}`} disabled={working} onClick={() => trim(i, 'start', -0.5)}>−</button><small>{r.start}</small><button className="btn small" aria-label={`${r.start}: ${r.later}`} disabled={working} onClick={() => trim(i, 'start', 0.5)}>+</button></span>
                    <span className="trim"><button className="btn small" aria-label={`${r.end}: ${r.earlier}`} disabled={working} onClick={() => trim(i, 'end', -0.5)}>−</button><small>{r.end}</small><button className="btn small" aria-label={`${r.end}: ${r.later}`} disabled={working} onClick={() => trim(i, 'end', 0.5)}>+</button></span>
                  </div>
                  <div className="row">
                    <button className="btn small" disabled={working || i === 0} onClick={() => move(i, -1)}>{r.up}</button>
                    <button className="btn small" disabled={working || i === segs.length - 1} onClick={() => move(i, 1)}>{r.down}</button>
                    <button className="btn small" disabled={working} aria-expanded={choose === i} onClick={() => setChoose(choose === i ? null : i)}>{r.replace}</button>
                    <button className="btn small danger" disabled={working || segs.length <= 1} onClick={() => edit(segs.filter((_, j) => j !== i))}>{r.remove}</button>
                  </div>
                  {choose === i && <Offers options={options} onPick={pick} />}
                </li>
              );
            })}
          </ol>
          <p className={`small ${total > limits.maxSeconds ? 'bad' : 'muted'}`}>{fill(r.total, { n: Math.round(total) })}</p>
          <div className="row">
            <button className="btn small" disabled={working || segs.length >= limits.maxSegments} aria-expanded={choose === 'add'} onClick={() => setChoose(choose === 'add' ? null : 'add')}>{r.addExcerpt}</button>
            <div className="segs fit soundsegs" role="group" aria-label={r.sound}>
              <button className={`seg ${!mute ? 'on' : ''}`} aria-pressed={!mute} disabled={working} onClick={() => { dirtyRef.current = true; setMute(false); }}>{r.sound}</button>
              <button className={`seg ${mute ? 'on' : ''}`} aria-pressed={mute} disabled={working} onClick={() => { dirtyRef.current = true; setMute(true); }}>{r.mute}</button>
            </div>
          </div>
          {choose === 'add' && <Offers options={options} onPick={pick} />}
          <div className="row">
            <button className="btn primary" disabled={busy || working || !segs.length || !(dirty || draft?.stale || reel.status === 'failed' || !draft)} onClick={() => run(() => api.reelRender({ segments: segs.map((g) => ({ sourceId: g.sourceId, start: g.start, end: g.end })), mute }), true)}>{r.regenerate}</button>
            <button className="btn" disabled={busy || working} onClick={() => { if (confirm(r.autoAgainConfirm)) run(() => api.reelRender({ auto: true, mute }), true); }}>{r.autoAgain}</button>
          </div>
        </section>
      )}

      {draft && reel && reel.status === 'ready' && !draft.stale && !dirty && !draft.published && (
        <section className="card stack" aria-label={r.publish}>
          <label className="check"><input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} /> <span>{r.rights}</span></label>
          <p className="muted small">{r.publishHint}</p>
          {reel.published && <p className="muted small">{r.replaceHint}</p>}
          <button className="btn primary big" disabled={busy || !rights} onClick={() => run(() => api.reelPublish(draft.token)).then(() => setRights(false))}>{r.publish}</button>
        </section>
      )}

      {reel && (draft || sources.length > 0 || reel.status !== 'empty') && (
        <button className="btn small danger start" disabled={busy || !!up} onClick={() => { if (confirm(r.discardConfirm)) run(api.reelDiscardDraft, true); }}>{r.discard}</button>
      )}
    </>
  );
}

function Offers({ options, onPick }: { options: { source: ReelSource; c: ReelCand }[]; onPick: (o: { source: ReelSource; c: ReelCand }) => void }) {
  const x = useX();
  const r = x.reel;
  if (!options.length) return <p className="muted small">{r.noCands}</p>;
  return (
    <ul className="clist tightlist offers" aria-label={r.choose}>
      {options.slice(0, 12).map((o) => (
        <li key={`${o.source.id}:${o.c.start}`} className="row between">
          <span className="grow small"><span dir="auto">{o.source.title}</span> <span dir="ltr">{clock(o.c.start)} – {clock(o.c.end)}</span>
            {o.c.uncertain && <span className="pill k-context">{r.uncertain}</span>}{r.why[o.c.why] && <small className="muted block">{r.why[o.c.why]}</small>}</span>
          <button className="btn small primary" onClick={() => onPick(o)}>{r.add}</button>
        </li>
      ))}
    </ul>
  );
}
