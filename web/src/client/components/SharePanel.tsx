import qrcode from 'qrcode-generator';
import { useEffect, useMemo, useState } from 'react';
import { api, ShareItem } from '../api';
import { fill, useT } from '../i18n';
import { errText } from '../me';
import { useX } from '../strings';

function Qr({ text, label }: { text: string; label: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    const n = q.getModuleCount();
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c} ${r}h1v1h-1z`;
    return { n, d };
  }, [text]);
  return (
    <svg className="qr" viewBox={`-2 -2 ${svg.n + 4} ${svg.n + 4}`} role="img" aria-label={label} shapeRendering="crispEdges">
      <rect x="-2" y="-2" width={svg.n + 4} height={svg.n + 4} fill="#fff" /><path d={svg.d} fill="#0b2545" />
    </svg>
  );
}

/** Owner side of private doubles sharing: create an invite (link + QR), see who joined, revoke. */
export function SharePanel({ videoId }: { videoId: string }) {
  const t = useT();
  const x = useX();
  const [shares, setShares] = useState<ShareItem[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api.shares(videoId).then((r) => setShares(r.shares)).catch(() => undefined);
  useEffect(() => { load(); }, [videoId]);
  const create = async () => {
    setErr(null);
    try { const r = await api.createShare(videoId); setLink(r.url); setCopied(false); await load(); } catch (e) { setErr(errText(e, {}, t.errors)); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(link!); setCopied(true); } catch { /* the link stays visible to copy by hand */ } };
  const revoke = async (id: string) => { if (!confirm(x.share.revokeConfirm)) return; await api.revokeShare(videoId, id).catch(() => undefined); setLink(null); await load(); };
  return (
    <details className="card">
      <summary>{x.share.title}{shares.some((s) => s.accepted_at) && <span className="pill st-complete" style={{ marginInlineStart: 8 }}>{fill(x.share.sharedWith, { n: shares.filter((s) => s.accepted_at).length })}</span>}</summary>
      <div className="stack" style={{ paddingBlockStart: 8 }}>
        <p className="muted">{x.share.body}</p>
        {!link && <button className="btn primary" onClick={create}>{x.share.create}</button>}
        {err && <p className="notice error" role="alert">{err}</p>}
        {link && (
          <div className="stack tight">
            <p className="notice">{x.share.linkReady}</p>
            <input readOnly dir="ltr" value={link} aria-label={x.share.copy} onFocus={(e) => e.target.select()} />
            <div className="row">
              <button className="btn primary grow" onClick={copy}>{copied ? x.share.copied : x.share.copy}</button>
              {'share' in navigator && <button className="btn" onClick={() => navigator.share({ url: link }).catch(() => undefined)}>{x.share.shareNative}</button>}
            </div>
            <Qr text={link} label={x.share.qr} />
            <p className="muted small center">{x.share.qr}</p>
          </div>
        )}
        {shares.length > 0 && (
          <ul className="list">
            {shares.map((s) => (
              <li key={s.id} className="row">
                <span className="grow" dir="auto">{s.accepted_at ? fill(x.share.joined, { name: s.partner || x.share.someone }) : x.share.waiting}</span>
                <button className="btn small danger" onClick={() => revoke(s.id)}>{x.share.revoke}</button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
