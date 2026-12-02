import { useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, VideoDetail } from '../api';
import { navigate } from '../App';
import { CourtMarker } from '../components/CourtMarker';
import { IdentityPicker } from '../components/IdentityPicker';
import { ReportView } from '../components/ReportView';
import { fill, useT } from '../i18n';
import { SharePanel } from '../components/SharePanel';
import { useX } from '../strings';

export function VideoPage({ id }: { id: string }) {
  const t = useT();
  const x = useX();
  const [d, setD] = useState<VideoDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [fixing, setFixing] = useState(false);
  const [marking, setMarking] = useState(false);
  const timer = useRef<number>(0);

  const load = useCallback(async () => {
    try {
      const r = await api.video(id);
      setD(r);
      setErr(null);
      return r;
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 404 ? t.errors.notFound : e instanceof ApiError && e.status === 0 ? t.errors.network : t.errors.generic);
      return null;
    }
  }, [id]);

  // poll while something is in flight; stop when the state is terminal
  useEffect(() => {
    let alive = true;
    const tick = async () => {
      const r = await load();
      if (!alive) return;
      const s = r?.video.status;
      const settled = s === 'ready' || s === 'failed' || s === 'needs_identity' || s === 'uploading';
      const pending = r?.points.some((p) => p.status === 'pending') || (r?.report && !r.report.current);
      if (!r || !settled || (s === 'ready' && pending)) timer.current = window.setTimeout(tick, document.hidden ? 6000 : 2000);
    };
    tick();
    return () => { alive = false; clearTimeout(timer.current); };
  }, [load, d?.video.status === 'ready' ? d?.video.analysisRev : d?.video.status]);

  const act = async (f: () => Promise<unknown>) => {
    try { await f(); await load(); } catch (e) { setErr(e instanceof ApiError && e.status === 0 ? t.errors.network : t.errors.generic); }
  };
  const remove = async () => {
    if (!confirm(t.deleteConfirm)) return;
    try { await api.remove(id); navigate('/coach'); } catch { setErr(t.errors.generic); }
  };

  if (!d) return err ? <p className="notice error" role="alert">{err} <a className="link" href="#/coach">{t.back}</a></p> : <p className="muted">{t.loading}</p>;
  const { video: v, job } = d;
  const stage = job?.status === 'queued' || job?.status === 'dispatched' ? 'queued' : job?.stage ?? 'queued';
  const footer = (
    <div className="row end">
      <button className="btn small danger" onClick={remove}>{t.delete}</button>
    </div>
  );

  let body;
  if (v.status === 'uploading') {
    body = <div className="card stack"><h2>{t.uploadIncomplete}</h2><p>{t.uploadIncompleteHint}</p><a className="btn primary" href="#/new">{t.newAnalysis}</a></div>;
  } else if (v.status === 'uploaded' || v.status === 'processing') {
    const known = job?.status === 'running' && job.progress > 0;
    body = (
      <div className="card stack" aria-live="polite">
        <h2>{t.processingTitle}</h2>
        <div className={`bar ${known ? '' : 'indeterminate'}`}><div style={known ? { inlineSize: `${Math.round(job!.progress * 100)}%` } : undefined} /></div>
        <div className="row muted small">
          <span className="grow">{known ? t.stages[stage] ?? stage : job?.status === 'dispatched' ? t.waitingForWorker : t.stages.queued}</span>
          {known && <span dir="ltr">{Math.round(job!.progress * 100)}%</span>}
        </div>
        {job && job.attempts > 1 && <p className="muted small">{fill(t.attempt, { a: job.attempts, m: job.maxAttempts })}</p>}
        <p className="muted small">{t.processingLeave}</p>
        <button className="btn small" onClick={() => act(() => api.cancel(id))}>{t.cancel}</button>
      </div>
    );
  } else if (v.status === 'failed') {
    const cancelled = v.statusDetail === 'cancelled';
    body = (
      <div className="card stack">
        <h2>{cancelled ? t.cancelledTitle : t.failedTitle}</h2>
        {!cancelled && v.statusDetail && <p className="muted small" dir="auto">{v.statusDetail}</p>}
        {(cancelled || !job || job.retryable) && <button className="btn primary" onClick={() => act(() => api.retry(id))}>{t.retry}</button>}
      </div>
    );
  } else if (v.status === 'needs_identity' || fixing) {
    body = <IdentityPicker videoId={id} initial={v.identity} onDone={async () => { await load(); setFixing(false); }} onCancel={fixing ? () => setFixing(false) : undefined} />;
  } else if (marking) {
    // the detail is reloaded before the marker closes, so the report shown next already belongs to the new revision
    body = <CourtMarker videoId={id} onDone={async () => { await load(); setMarking(false); }} onCancel={() => setMarking(false)} />;
  } else {
    body = <ReportView detail={d} reload={load} onFixIdentity={() => setFixing(true)} onMarkCourt={() => setMarking(true)} />;
  }
  return (
    <div className="stack">
      <h1 dir="auto" className="vtitle">{v.title}</h1>
      {err && <p className="notice error" role="alert">{err}</p>}
      {body}
      {v.shared && <p className="muted small">{x.share.copyNote}</p>}
      {!v.shared && (v.status === 'ready' || v.status === 'analyzing') && !fixing && !marking && <SharePanel videoId={id} />}
      {!v.shared && v.status === 'ready' && !fixing && !marking && <a className="btn" href={`#/post/new/${id}`}>{x.post.shareToFeed}</a>}
      {footer}
    </div>
  );
}
