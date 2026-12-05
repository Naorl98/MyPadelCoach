import { ReactElement, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { fill, useT } from '../i18n';
import { useMe } from '../me';
import { useX } from '../strings';
import { Avatar, ConfirmBox } from './Avatar';
import { useModal } from './dialog';

export type Tab = 'feed' | 'coach' | 'market' | 'chat';
type Item = Tab | 'upload';
/** In reading order: in Hebrew the marketplace is the rightmost item and chat the leftmost. The bar is laid out
 *  by the document direction alone; nothing reverses it a second time. */
const ITEMS: Item[] = ['market', 'coach', 'upload', 'feed', 'chat'];
export const TAB_HREF: Record<Tab, string> = { feed: '#/', coach: '#/coach', market: '#/market', chat: '#/chat' };

/** A padel racket: round head, drilled holes, short handle. */
const RACKET = <><circle cx="9.5" cy="8.5" r="6" /><path d="M7.3 6.6h.01M11.7 6.6h.01M9.5 8.8h.01M7.3 11h.01M11.700 11h.01" strokeWidth="2" /><path d="M9.5 14.5V21" strokeWidth="2.6" /></>;

const ICON: Record<Tab, ReactElement> = {
  feed: <><rect x="3.5" y="4.5" width="17" height="15" rx="2.5" /><path d="M10.2 9.2v5.6l4.8-2.8z" /></>,
  // a padel court seen from above: the frame, the net, the two service lines
  coach: <><rect x="5" y="3" width="14" height="18" rx="1.5" /><path d="M5 12h14M5 7.5h14M5 16.5h14M12 7.5v9" /></>,
  // the racket with a sale price tag tied to its handle
  market: <>
    {RACKET}
    <path d="M10.8 17.4c1.5 0 2.5-.5 3.500-1.500" strokeWidth="1.2" />
    <path className="tagfill" d="M14.1 14.6l3.300-3.400h4.100v4.100l-3.400 3.300a1 1 0 0 1-1.400 0l-2.600-2.600a1 1 0 0 1 0-1.400z" strokeWidth="1.4" />
    <path d="M19.3 13.400h.01" strokeWidth="1.8" />
  </>,
  chat: <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4h11A2.5 2.5 0 0 1 20 6.5v7a2.5 2.5 0 0 1-2.5 2.5H11l-4.5 4v-4A2.5 2.5 0 0 1 4 13.5z" />,
};

/** The wordmark: both "ll" pairs carry the ball colour. Latin letters in both languages. */
export function Wordmark() {
  return <span className="wm" dir="ltr" translate="no">Vo<i>ll</i>eyA<i>ll</i>ey</span>;
}

/** The wordmark in the top bar: it leads to the feed. */
export function HomeLink() {
  const x = useX();
  return <a className="brand" href="#/" aria-label={x.shell.home}><Wordmark /></a>;
}

/** The three things a member can upload, in a sheet that rises from the bottom. */
function UploadSheet({ onClose }: { onClose: () => void }) {
  const x = useX();
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, onClose);
  const s = x.shell;
  const paths: [string, string, string, ReactElement][] = [
    ['#/post/new', s.upPost, s.upPostHint, ICON.feed],
    ['#/new', s.upPrivate, s.upPrivateHint, <><rect x="5" y="10.5" width="14" height="10" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></>],
    ['#/market/new', s.upRacket, s.upRacketHint, <g transform="translate(2.5 0)">{RACKET}</g>],
  ];
  return (
    <div className="scrim" onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="sheet" role="dialog" aria-modal="true" aria-labelledby="upsheet-h" tabIndex={-1}>
        <div className="sheethead">
          <h2 id="upsheet-h">{s.uploadTitle}</h2>
          <button type="button" className="iconbtn" aria-label={s.close} onClick={onClose}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </div>
        {paths.map(([href, title, hint, icon], i) => (
          <a key={href} className="path" href={href} onClick={onClose} data-autofocus={i === 0 ? '' : undefined}>
            <span className="pathicon" aria-hidden><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{icon}</svg></span>
            <span className="grow"><b>{title}</b><span>{hint}</span></span>
          </a>
        ))}
      </div>
    </div>
  );
}

export function Nav({ active, unread }: { active: Tab | null; unread: number }) {
  const x = useX();
  const [sheet, setSheet] = useState(false);
  return (
    <>
      <nav className="tabbar" aria-label={x.navLabel}>
        <div className="tabs">
          {ITEMS.map((it) => (it === 'upload' ? (
            <button key={it} type="button" className="tab upl" aria-haspopup="dialog" aria-expanded={sheet} onClick={() => setSheet(true)}>
              <span className="up" aria-hidden><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg></span>
              <span className="tablabel">{x.tabs.upload}</span>
            </button>
          ) : (
            <a key={it} href={TAB_HREF[it]} className={`tab ${active === it ? 'on' : ''}`} aria-current={active === it ? 'page' : undefined}>
              <span className="tabicon">
                <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden>{ICON[it]}</svg>
                {it === 'chat' && unread > 0 && <span className="badge" aria-label={fill(x.unread, { n: unread })}>{unread > 99 ? '99+' : unread}</span>}
              </span>
              <span className="tablabel">{x.tabs[it]}</span>
            </a>
          )))}
        </div>
      </nav>
      {sheet && <UploadSheet onClose={() => setSheet(false)} />}
    </>
  );
}

/** The member's picture in the top bar: a button that opens the account menu. */
export function AvatarMenu() {
  const t = useT();
  const x = useX();
  const { me, reload } = useMe();
  const [open, setOpen] = useState(false);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const close = (refocus: boolean) => { setOpen(false); setAsking(false); setErr(''); if (refocus) btn.current?.focus(); };
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) close(false); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); close(true); } };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', key); };
  }, [open]);
  // the first item takes focus when the menu opens
  useEffect(() => { if (open && !asking) menu.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus(); }, [open, asking]);
  if (!me) return null;
  const s = x.shell;
  const n = me.social.requests;
  const name = me.displayName || me.username || '';
  const move = (e: React.KeyboardEvent) => {
    const list = [...(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = list.indexOf(document.activeElement as HTMLElement);
    const to = e.key === 'ArrowDown' ? list[(i + 1) % list.length] : e.key === 'ArrowUp' ? list[(i - 1 + list.length) % list.length] : e.key === 'Home' ? list[0] : e.key === 'End' ? list[list.length - 1] : null;
    if (to) { e.preventDefault(); to.focus(); }
  };
  const logout = async () => {
    setBusy(true);
    try { await api.logout(); await reload(); } catch { setErr(t.errors.generic); setBusy(false); }
  };
  return (
    <div className="avwrap" ref={wrap} onBlur={(e) => { if (open && e.relatedTarget && !wrap.current?.contains(e.relatedTarget as Node)) close(false); }}>
      <button ref={btn} type="button" className="avbtn" aria-haspopup="menu" aria-expanded={open} aria-label={n > 0 ? fill(s.menuRequests, { name, n }) : fill(s.menu, { name })}
        onClick={() => (open ? close(false) : setOpen(true))}
        onKeyDown={(e) => { if (e.key === 'ArrowDown' && !open) { e.preventDefault(); setOpen(true); } }}>
        <Avatar sm name={name} url={me.avatarUrl} />
        {n > 0 && <span className="dot" aria-hidden />}
      </button>
      {open && (
        <div className="avmenu" ref={menu}>
          {asking ? (
            <ConfirmBox title={s.logoutTitle} action={s.logout} danger busy={busy} onCancel={() => close(true)} onConfirm={logout}>
              <p className="small">{s.logoutBody}</p>
              {err && <p className="notice error" role="alert">{err}</p>}
            </ConfirmBox>
          ) : (
            <div role="menu" aria-label={fill(s.menu, { name })} onKeyDown={move}>
              <a role="menuitem" className="mi" href="#/profile" onClick={() => close(false)}>{s.myProfile}</a>
              {n > 0 && <a role="menuitem" className="mi" href="#/settings/requests" onClick={() => close(false)}>{s.requests}<span className="count">{n > 99 ? '99+' : n}</span></a>}
              <a role="menuitem" className="mi" href="#/settings" onClick={() => close(false)}>{s.settings}</a>
              <button role="menuitem" type="button" className="mi danger" onClick={() => setAsking(true)}>{s.logout}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
