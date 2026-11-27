import { useEffect, useRef, useState } from 'react';
import { api, ApiError, Mode } from '../api';
import { navigate } from '../App';
import { useT } from '../i18n';
import { pendingUploadFor, uploadVideo, validateFile } from '../uploader';

const MODES: Mode[] = ['bad', 'good', 'open', 'points', 'match'];
const FOCUS = ['positioning', 'recovery', 'coordination', 'footwork'] as const;

export function NewAnalysis() {
  const t = useT();
  const [file, setFile] = useState<File | null>(null);
  const [mode, setMode] = useState<Mode>('open');
  const [focus, setFocus] = useState<string[]>([]);
  const [level, setLevel] = useState('beginner');
  const [problem, setProblem] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ sent: number; total: number; resumed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const [noStorage, setNoStorage] = useState(false);
  useEffect(() => { api.health().then((h) => setNoStorage(h.storage === false)).catch(() => undefined); }, []);

  const pick = (f: File | null) => {
    setProblem(null);
    setProgress(null);
    if (!f) return setFile(null);
    const p = validateFile(f);
    if (p) { setFile(null); return setProblem(t.errors[p]); }
    setFile(f);
  };

  const start = async () => {
    if (!file) return;
    setBusy(true);
    setProblem(null);
    abort.current = new AbortController();
    try {
      const id = await uploadVideo(file, {
        mode, focus, level, signal: abort.current.signal,
        onProgress: (p) => setProgress({ sent: p.sentBytes, total: p.totalBytes, resumed: p.resumed }),
      });
      navigate(`/v/${id}`);
    } catch (e) {
      if (e instanceof DOMException) setProblem(t.uploadPaused);
      else if (e instanceof ApiError && e.status === 0) setProblem(`${t.errors.network} ${t.uploadPaused}`);
      else if (e instanceof ApiError && e.code === 'storage_unavailable') setProblem(t.errors.storage);
      else if (e instanceof ApiError && e.code === 'unsupported_type') setProblem(t.errors.type);
      else if (e instanceof ApiError && e.code === 'file_too_large') setProblem(t.errors.size);
      else setProblem(`${t.errors.generic} ${t.uploadPaused}`);
    } finally {
      setBusy(false);
    }
  };

  const pct = progress ? Math.floor((progress.sent / Math.max(progress.total, 1)) * 100) : 0;
  const mb = (n: number) => (n / 1024 / 1024).toFixed(n > 1024 ** 3 ? 0 : 1);
  return (
    <div className="stack">
      <h1>{t.newAnalysis}</h1>
      {noStorage && <p className="notice error" role="alert">{t.errors.storage}</p>}
      <label className={`drop ${file ? 'has' : ''}`}>
        <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" disabled={busy} onChange={(e) => pick(e.target.files?.[0] ?? null)} />
        <strong dir="auto">{file ? file.name : t.chooseVideo}</strong>
        <span className="muted small">{file ? `${mb(file.size)} MB` : t.chooseHint}</span>
      </label>
      {file && !busy && pendingUploadFor(file) && <p className="notice">{t.uploadResumeFound}</p>}

      <fieldset disabled={busy}>
        <legend>{t.whatIsIt}</legend>
        <div className="choices">
          {MODES.map((m) => (
            <label key={m} className={`choice ${mode === m ? 'on' : ''}`}>
              <input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />
              <strong>{t.modes[m]}</strong>
              <span className="muted small">{t.modeHints[m]}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset disabled={busy}>
        <legend>{t.focusTitle}</legend>
        <div className="chips">
          {FOCUS.map((f) => (
            <label key={f} className={`chip ${focus.includes(f) ? 'on' : ''}`}>
              <input type="checkbox" checked={focus.includes(f)} onChange={() => setFocus((x) => (x.includes(f) ? x.filter((y) => y !== f) : [...x, f]))} />
              {t.focus[f]}
            </label>
          ))}
        </div>
        {focus.includes('footwork') && <p className="muted small">{t.footworkNote}</p>}
      </fieldset>

      <fieldset disabled={busy}>
        <legend>{t.levelTitle}</legend>
        <div className="chips">
          {(['beginner', 'advanced'] as const).map((l) => (
            <label key={l} className={`chip ${level === l ? 'on' : ''}`}>
              <input type="radio" name="level" checked={level === l} onChange={() => setLevel(l)} />
              {t.levels[l]}
            </label>
          ))}
        </div>
      </fieldset>

      {problem && <p className="notice error" role="alert">{problem}</p>}
      {busy && progress && (
        <div className="stack tight" aria-live="polite">
          <div className="bar"><div style={{ inlineSize: `${pct}%` }} /></div>
          <div className="row muted small">
            <span className="grow">{progress.resumed ? t.uploadResumed : t.uploading}</span>
            <span dir="ltr">{mb(progress.sent)} / {mb(progress.total)} MB · {pct}%</span>
          </div>
        </div>
      )}
      {busy
        ? <button className="btn" onClick={() => abort.current?.abort()}>{t.cancel}</button>
        : <button className="btn primary big" disabled={!file} onClick={start}>{t.startUpload}</button>}
      <p className="muted small">{t.privacyNote}</p>
    </div>
  );
}
