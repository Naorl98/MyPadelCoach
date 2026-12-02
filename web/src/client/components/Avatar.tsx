import { ReactNode, useEffect, useRef, useState } from 'react';
import { useT } from '../i18n';

/** A member's picture, or the first letter of the name when there is none (or it fails to load). Decorative: the name is always next to it. */
export function Avatar({ name, url, sm, grp }: { name: string | null | undefined; url?: string | null; sm?: boolean; grp?: boolean }) {
  const [broken, setBroken] = useState(false);
  useEffect(() => setBroken(false), [url]);
  return (
    <span className={`avatar${sm ? ' sm' : ''}${grp ? ' grp' : ''}`} aria-hidden>
      {url && !broken ? <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} /> : (name || '?').slice(0, 1)}
    </span>
  );
}

/** An in-page confirmation: the question, what happens, and two buttons. Focus moves to it when it opens; Escape cancels. */
export function ConfirmBox({ title, children, action, danger, busy, onConfirm, onCancel }: {
  title: string; children?: ReactNode; action: string; danger?: boolean; busy?: boolean; onConfirm: () => void; onCancel: () => void;
}) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.scrollIntoView({ block: 'nearest' }); }, []);
  return (
    <div ref={ref} tabIndex={-1} className="card stack tight confirmbox" role="alertdialog" aria-label={title} onKeyDown={(e) => { if (e.key === 'Escape') onCancel(); }}>
      <b>{title}</b>
      {children}
      <div className="row">
        <button type="button" className={`btn tap ${danger ? 'danger on' : 'primary'}`} disabled={busy} onClick={onConfirm}>{action}</button>
        <button type="button" className="btn tap" disabled={busy} onClick={onCancel}>{t.cancel}</button>
      </div>
    </div>
  );
}
