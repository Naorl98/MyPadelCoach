import { useEffect, useMemo, useState } from 'react';
import { api, Court, VideoDetail } from '../api';
import { clock, fill, useT } from '../i18n';
import { errText, useMe } from '../me';
import { useX } from '../strings';
import { uploadPostFile } from '../uploader';
import { CLIP_MAX_S, CLIP_MIN_S, Range, rangeProblem, Trim } from '../components/Trim';
import { AuthCard } from './Profile';

const MAX_FILE = 300 * 1024 * 1024;

/** New feed post: from a file on the device, or from a segment of one of the user's own analyses. */
export function Compose({ videoId, initial }: { videoId?: string; initial?: Range }) {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  const [file, setFile] = useState<File | null>(null);
  const [video, setVideo] = useState<VideoDetail | null>(null);
  const [src, setSrc] = useState<string | null>(null);
  const [range, setRange] = useState<Range>({ start: 0, end: 0 });
  const [caption, setCaption] = useState('');
  const [courts, setCourts] = useState<Court[]>([]);
  const [courtId, setCourtId] = useState('');
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [pct, setPct] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const registered = !!me?.registered;

  useEffect(() => { if (registered) api.courts('').then((r) => setCourts(r.courts.filter((c) => c.status === 'active'))).catch(() => undefined); }, [registered]);
  useEffect(() => {
    if (!videoId || !registered) return;
    (async () => {
      try {
        const d = await api.video(videoId);
        setVideo(d);
        setSrc((await api.mediaUrls(videoId, ['playback.mp4'])).urls['playback.mp4']);
      } catch (e) { setErr(errText(e, x.compose.errors, t.errors)); }
    })();
  }, [videoId, registered]);
  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setSrc(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const findings = useMemo(() => (video?.report?.data.findings ?? []).filter((f) => f.evidence.end > range.start && f.evidence.start < range.end), [video, range.start, range.end]);
  useEffect(() => { setPicked((old) => new Set([...old].filter((id) => findings.some((f) => f.id === id)))); }, [findings]);

  if (!me) return <p className="muted">{t.loading}</p>;
  if (!registered) return <><h1>{x.compose.title}</h1><p className="notice">{x.feed.membersOnly}</p><AuthCard /></>;

  const pick = (f: File | null) => {
    setErr(null);
    if (!f) return;
    const ext = f.name.toLowerCase().split('.').pop() ?? '';
    if (!['mp4', 'mov', 'm4v'].includes(ext) && !f.type.startsWith('video/')) return setErr(x.compose.errors.unsupported_type);
    if (f.size > MAX_FILE) return setErr(x.compose.errors.file_too_large);
    setFile(f);
  };
  const submit = async () => {
    setBusy(true);
    setErr(null);
    try {
      const meta = { start: range.start, end: range.end, caption, courtId: courtId || null };
      let id: string;
      if (videoId) id = (await api.createPost({ origin: 'analysis', videoId, findingIds: [...picked], ...meta })).id;
      else {
        const f = file!;
        const c = await api.createPost({ origin: 'upload', filename: f.name, size: f.size, contentType: f.type || 'video/mp4', ...meta });
        id = c.id;
        setPct(0);
        await uploadPostFile(f, id, c.partSize!, (sent) => setPct(Math.round((sent / f.size) * 100)));
        await api.completePost(id);
      }
      location.hash = `/p/${id}`;
    } catch (e) {
      setErr(errText(e, x.compose.errors, t.errors));
      setBusy(false);
      setPct(null);
    }
  };
  const ready = !!src && range.end > range.start && !rangeProblem(range);
  return (
    <div className="stack">
      <h1>{x.compose.title}</h1>
      {videoId ? <p className="muted">{x.compose.fromAnalysis}{video ? `: ${video.video.title}` : ''}</p> : (
        <label className="drop">
          <input type="file" accept="video/mp4,video/quicktime,.mp4,.mov,.m4v" disabled={busy} onChange={(e) => pick(e.target.files?.[0] ?? null)} />
          <b>{file ? file.name : x.compose.pick}</b>
          <span className="muted small">{x.compose.pickHint}</span>
        </label>
      )}
      {!videoId && !file && <p className="muted small">{x.compose.orAnalysis}</p>}
      {src && (
        <section className="card stack tight">
          <h2>{x.compose.trim}</h2>
          <p className="muted small">{fill(x.compose.trimHint, { min: CLIP_MIN_S, max: CLIP_MAX_S })}</p>
          <Trim src={src} value={range} onChange={setRange} initial={initial} />
        </section>
      )}
      {src && videoId && (
        <fieldset className="card stack tight">
          <legend>{x.compose.findings}</legend>
          <p className="muted small">{x.compose.findingsHint}</p>
          {findings.length === 0 && <p className="muted">{x.compose.noFindings}</p>}
          {findings.map((f) => (
            <label key={f.id} className="check">
              <input type="checkbox" checked={picked.has(f.id)} onChange={(e) => setPicked((old) => { const n = new Set(old); if (e.target.checked) n.add(f.id); else n.delete(f.id); return n; })} />
              <span dir="auto">{f.title} <small className="muted" dir="ltr">{clock(f.evidence.start)}</small></span>
            </label>
          ))}
        </fieldset>
      )}
      {src && (
        <section className="card stack">
          <label className="field"><span>{x.compose.caption} <small className="muted">({x.profile.optional})</small></span>
            <textarea dir="auto" maxLength={500} rows={3} placeholder={x.compose.captionHint} value={caption} onChange={(e) => setCaption(e.target.value)} />
          </label>
          <label className="field"><span>{x.compose.court}</span>
            <select value={courtId} onChange={(e) => setCourtId(e.target.value)}>
              <option value="">{x.compose.noCourt}</option>
              {courts.map((c) => <option key={c.id} value={c.id}>{c.name}{c.city ? `, ${c.city}` : ''}</option>)}
            </select>
          </label>
        </section>
      )}
      {src && <p className="muted small">{x.compose.privacy}</p>}
      {err && <p className="notice error" role="alert">{err}</p>}
      {pct !== null && <p className="notice" role="status">{fill(x.compose.uploading, { pct })}</p>}
      {src && <button className="btn primary big" disabled={!ready || busy} onClick={submit}>{x.compose.next}</button>}
    </div>
  );
}
