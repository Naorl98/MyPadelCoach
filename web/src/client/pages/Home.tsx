import { useEffect, useState } from 'react';
import { api, ApiError, VideoListItem } from '../api';
import { clock, useT } from '../i18n';

export function Home() {
  const t = useT();
  const [videos, setVideos] = useState<VideoListItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api.listVideos().then((r) => { setVideos(r.videos); setErr(null); }).catch((e) => setErr(e instanceof ApiError && e.status === 0 ? t.errors.network : t.errors.generic));
  useEffect(() => {
    load();
    const id = setInterval(() => { if (!document.hidden) load(); }, 8000);
    return () => clearInterval(id);
  }, []);
  return (
    <>
      <section className="hero">
        <h1>{t.tagline}</h1>
        <a className="btn primary big" href="#/new">{t.newAnalysis}</a>
      </section>
      <h2>{t.history}</h2>
      {err && <p className="notice error" role="alert">{err} <button className="btn small" onClick={load}>{t.retry}</button></p>}
      {!videos && !err && <p className="muted">{t.loading}</p>}
      {videos && videos.length === 0 && <p className="muted">{t.emptyHistory}</p>}
      <ul className="list">
        {videos?.map((v) => (
          <li key={v.id}>
            <a className="card row" href={`#/v/${v.id}`}>
              <div className="grow">
                <div className="title" dir="auto">{v.title}</div>
                <div className="muted small">
                  {t.modes[v.mode]} · {new Date(v.created_at).toLocaleDateString()} {v.duration ? `· ${clock(v.duration)}` : ''}
                </div>
              </div>
              <span className={`pill s-${v.status}`}>
                {t.statusLabels[v.status] ?? v.status}
                {v.status === 'processing' && v.job_progress ? ` ${Math.round(v.job_progress * 100)}%` : ''}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}
