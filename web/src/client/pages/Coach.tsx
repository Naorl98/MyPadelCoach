import { useContext, useEffect, useState } from 'react';
import { api, ApiError, VideoListItem } from '../api';
import { clock, fill, I18n, useT } from '../i18n';
import { useMe } from '../me';
import { LevelBadge } from './Profile';
import { useX, XStrings } from '../strings';

type State = keyof XStrings['coach']['states'];
type Group = 'active' | 'input' | 'done';

/** One understandable state per analysis, derived from the upload, the job and the current report. */
export function videoState(v: VideoListItem, x: XStrings): { state: State; group: Group; hint: string } {
  const h = x.coach.hints;
  if (v.status === 'uploading') return { state: 'uploading', group: 'input', hint: h.uploading };
  if (v.status === 'uploaded' || v.status === 'processing') return { state: 'processing', group: 'active', hint: h.processing };
  if (v.status === 'failed') {
    if (v.status_detail === 'cancelled') return { state: 'cancelled', group: 'done', hint: h.failedRetry };
    return { state: 'failed', group: 'done', hint: v.job_retryable === 0 ? h.failedFinal : h.failedRetry };
  }
  if (v.status === 'needs_identity') return { state: 'identity', group: 'input', hint: h.identity };
  if (v.status === 'analyzing' || v.findings_n === null) return { state: 'analyzing', group: 'active', hint: h.processing };
  if (v.needs_confirmation) return { state: 'confirm', group: 'input', hint: h.confirm };
  const n = v.findings_n ?? 0;
  const limited = v.court_status && v.court_status !== 'ok' ? h.partialCourt : v.points_limited > 0 ? h.partialPoints : null;
  if (n === 0) return { state: limited ? 'partial' : 'empty', group: 'done', hint: limited ?? v.headline ?? '' };
  const count = n === 1 ? h.finding1 : fill(h.findings, { n });
  if (limited) return { state: 'partial', group: 'done', hint: `${count}. ${limited}` };
  return { state: 'complete', group: 'done', hint: v.general ? `${count}. ${h.general}` : count };
}

export function Coach() {
  const t = useT();
  const x = useX();
  const [videos, setVideos] = useState<VideoListItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | Group>('all');
  const { me } = useMe();
  const { locale } = useContext(I18n);
  const load = () => api.listVideos().then((r) => { setVideos(r.videos); setErr(null); return r.videos; })
    .catch((e) => { setErr(e instanceof ApiError && e.status === 0 ? t.errors.network : t.errors.generic); return null; });
  useEffect(() => {
    let timer = 0, alive = true;
    // poll only while something is in flight and the page is visible
    const tick = async () => {
      const list = document.hidden ? videos : await load();
      if (!alive) return;
      const busy = !list || list.some((v) => ['uploaded', 'processing', 'analyzing'].includes(v.status));
      timer = window.setTimeout(tick, busy ? 6000 : 45000);
    };
    tick();
    return () => { alive = false; clearTimeout(timer); };
  }, []);

  const items = (videos ?? []).map((v) => ({ v, ...videoState(v, x) }));
  const counts = { active: items.filter((i) => i.group === 'active').length, input: items.filter((i) => i.group === 'input').length, done: items.filter((i) => i.group === 'done').length };
  const shown = items.filter((i) => filter === 'all' || i.group === filter);
  return (
    <>
      <section className="slab">
        <h1>{x.coach.title}</h1>
        <p>{x.coach.lede}</p>
        <a className="btn cta" href="#/new">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M12 16V5M7 9.5 12 5l5 4.5M5 19h14" /></svg>
          {x.coach.upload}
        </a>
      </section>

      <a className="card levelcard" href="#/level">
        <div className="grow">
          <h2>{x.level.card}</h2>
          <p className="muted small">{me?.level ? x.level.estimate : x.level.intro}</p>
        </div>
        {me?.level ? <LevelBadge level={me.level.level} /> : <span className="btn small primary">{x.level.cta}</span>}
      </a>

      <section className="stack" aria-labelledby="hist">
        <h2 id="hist">{x.coach.historyTitle}</h2>
        {err && <p className="notice error" role="alert">{err} <button className="btn small" onClick={() => load()}>{t.retry}</button></p>}
        {!videos && !err && <p className="muted">{t.loading}</p>}
        {videos && videos.length === 0 && <p className="emptybox">{x.coach.empty}</p>}
        {videos && videos.length > 0 && (
          <div className="segs" role="group" aria-label={x.coach.historyTitle}>
            {(['all', 'input', 'active', 'done'] as const).map((f) => (
              <button key={f} className={`seg ${filter === f ? 'on' : ''}`} aria-pressed={filter === f} onClick={() => setFilter(f)}>
                {x.coach.filters[f]}{f !== 'all' && counts[f] > 0 && <span className="count">{counts[f]}</span>}
              </button>
            ))}
          </div>
        )}
        {videos && videos.length > 0 && shown.length === 0 && <p className="muted">{x.coach.noneInFilter}</p>}
        <ul className="list">
          {shown.map(({ v, state, group, hint }) => (
            <li key={v.id}>
              <a className={`card vcard g-${group} st-${state}`} href={`#/v/${v.id}`}>
                <div className="row">
                  <span className={`pill st-${state}`}>
                    {x.coach.states[state]}{state === 'processing' && v.job_progress ? ` ${Math.round(v.job_progress * 100)}%` : ''}
                  </span>
                  <span className="muted small grow meta">{t.modes[v.mode]}, {new Date(v.created_at).toLocaleDateString(locale === 'he' ? 'he-IL' : 'en-GB')}{v.duration ? `, ${clock(v.duration)}` : ''}</span>
                </div>
                {hint && <p className="hint" dir="auto">{hint}</p>}
                {v.shared_from !== null && <p className="small"><span className="pill quiet">{x.share.sharedBadge}</span> {v.shared_from ? fill(x.share.sharedFrom, { name: v.shared_from }) : ''}</p>}
                {v.shared_with > 0 && <p className="small"><span className="pill quiet">{x.share.sharedBadge}</span> {fill(x.share.sharedWith, { n: v.shared_with })}</p>}
                <p className="muted small fname" dir="auto">{v.title}</p>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
