import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api, ApiError, Court, ListedUser, Me, Post, PublicProfile, ReportReason } from '../api';
import { resizeAvatar } from '../avatar';
import { Avatar, ConfirmBox } from '../components/Avatar';
import { fill, useT } from '../i18n';
import { errText, fmtLevel, levelBand, useMe } from '../me';
import { useX } from '../strings';
import { CodeForm } from './Auth';
import { MyReelSection, ProfileReelCard } from './Reel';
import { PostCard } from './Feed';

/** Kept for pages written before a verified session became a precondition of every screen; never shown now. */
export function AuthCard(_p: { onDone?: () => void }) { return null; }

function Row({ label, value, hidden }: { label: string; value: string | null; hidden?: boolean }) {
  const x = useX();
  return (
    <div className="prow">
      <dt>{label}</dt>
      <dd dir="auto">{value ?? <span className="muted">{x.profile.notSet}</span>}{hidden && <span className="pill quiet">{x.profile.hidden}</span>}</dd>
    </div>
  );
}

export function LevelBadge({ level, big }: { level: number; big?: boolean }) {
  const x = useX();
  return <span className={`lvl ${big ? 'big' : ''}`}><b dir="ltr">{fmtLevel(level)}</b><span>{levelBand(x, level)}</span></span>;
}

function CourtPicker({ value, onChange }: { value: Court[]; onChange: (c: Court[]) => void }) {
  const x = useX();
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Court[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [name, setName] = useState('');
  useEffect(() => {
    const id = setTimeout(() => api.courts(q).then((r) => setFound(r.courts)).catch(() => undefined), 250);
    return () => clearTimeout(id);
  }, [q]);
  const has = (c: Court) => value.some((v) => v.id === c.id);
  const toggle = (c: Court) => onChange(has(c) ? value.filter((v) => v.id !== c.id) : value.length < 8 ? [...value, c] : value);
  const suggest = async () => {
    if (name.trim().length < 2) return;
    const r = await api.suggestCourt(name.trim()).catch(() => null);
    if (r) { if (!has(r.court)) onChange([...value, r.court]); setName(''); setSuggesting(false); setQ(''); }
  };
  const list = [...value, ...found.filter((c) => !has(c))];
  return (
    <div className="stack tight">
      <input type="search" dir="auto" placeholder={x.profile.courtSearch} aria-label={x.profile.courtSearch} value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="chips">
        {list.map((c) => (
          <button type="button" key={c.id} className={`chip ${has(c) ? 'on' : ''}`} aria-pressed={has(c)} onClick={() => toggle(c)}>
            <span dir="auto">{c.name}{c.city ? `, ${c.city}` : ''}</span>{c.status === 'suggested' && <small> ({x.profile.courtPending})</small>}
          </button>
        ))}
      </div>
      {suggesting
        ? <div className="row"><input className="grow" dir="auto" maxLength={60} placeholder={x.profile.courtSuggestName} aria-label={x.profile.courtSuggestName} value={name} onChange={(e) => setName(e.target.value)} /><button type="button" className="btn small" onClick={suggest}>{x.profile.courtSuggestSend}</button></div>
        : <button type="button" className="link start" onClick={() => setSuggesting(true)}>{x.profile.courtSuggest}</button>}
    </div>
  );
}

function EditProfile({ me, onDone }: { me: Me; onDone: () => void }) {
  const t = useT();
  const x = useX();
  const { reload } = useMe();
  const [f, setF] = useState({ displayName: me.displayName ?? '', city: me.city ?? '', age: me.age ? String(me.age) : '', gender: me.gender ?? '', hand: me.hand ?? '', style: me.style ?? '' });
  const [vis, setVis] = useState(me.visibility);
  const [courts, setCourts] = useState<Court[]>(me.courts);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((o) => ({ ...o, [k]: e.target.value }));
  const eye = (k: string) => (
    <label className="eye"><input type="checkbox" checked={!!vis[k]} onChange={(e) => setVis((o) => ({ ...o, [k]: e.target.checked }))} /><span>{x.profile.visibleTo}</span></label>
  );
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api.saveProfile({ displayName: f.displayName, city: f.city || null, age: f.age ? Number(f.age) : null, gender: f.gender || null, hand: f.hand || null, style: f.style || null, visibility: vis, courtIds: courts.map((c) => c.id) });
      await reload();
      onDone();
    } catch (e2) { setErr(errText(e2, {}, t.errors)); } finally { setBusy(false); }
  };
  const sel = (k: 'gender' | 'hand' | 'style', opts: Record<string, string>) => (
    <select value={f[k]} onChange={set(k)}><option value="">{x.profile.notSet}</option>{Object.entries(opts).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
  );
  return (
    <form className="stack" onSubmit={save}>
      <h1>{x.profile.edit}</h1>
      <p className="notice">{x.profile.visibilityHint}</p>
      <div className="card stack">
        <label className="field"><span>{x.auth.displayName}</span><input dir="auto" required maxLength={40} value={f.displayName} onChange={set('displayName')} /></label>
        <label className="field"><span>{x.profile.city}</span><input dir="auto" maxLength={40} value={f.city} onChange={set('city')} /></label>{eye('city')}
        <label className="field"><span>{x.profile.age} <small className="muted">({x.profile.optional})</small></span><input type="number" inputMode="numeric" min={8} max={99} value={f.age} onChange={set('age')} /></label>{eye('age')}
        <label className="field"><span>{x.profile.gender} <small className="muted">({x.profile.optional})</small></span>{sel('gender', x.profile.genders)}</label>{eye('gender')}
        <label className="field"><span>{x.profile.hand}</span>{sel('hand', x.profile.hands)}</label>{eye('hand')}
        <label className="field"><span>{x.profile.style}</span>{sel('style', x.profile.styles)}</label>{eye('style')}
      </div>
      <div className="card stack">
        <h2>{x.profile.courts}</h2>
        <CourtPicker value={courts} onChange={setCourts} />{eye('courts')}
      </div>
      <div className="card stack">
        <div className="prow"><dt>{x.profile.level}</dt><dd>{me.level ? <LevelBadge level={me.level.level} /> : <span className="muted">{x.profile.noLevel}</span>}</dd></div>{eye('level')}
        <div className="prow"><dt>{x.profile.videoCount}</dt><dd>{me.videoCount}</dd></div>{eye('videoCount')}
      </div>
      {err && <p className="notice error" role="alert">{err}</p>}
      <div className="row"><button className="btn primary grow" disabled={busy}>{x.profile.save}</button><button type="button" className="btn" onClick={onDone}>{t.cancel}</button></div>
    </form>
  );
}

export function AccountSection({ me, open }: { me: Me; open?: boolean }) {
  const t = useT();
  const x = useX();
  const { reload } = useMe();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [out, setOut] = useState(false);
  const run = async (f: () => Promise<string>) => { try { const text = await f(); await reload(); setMsg(text ? { ok: true, text } : null); } catch (e) { setMsg({ ok: false, text: errText(e, { ...x.auth.errors, ...x.sign.errors }, t.errors) }); } };
  return (
    <details className="card" open={open || me.pendingEmail ? true : undefined}>
      <summary>{x.profile.account}</summary>
      <div className="stack" style={{ paddingBlockStart: 10 }}>
        <p><span className="muted">{x.sign.loginEmail}: </span><bdi dir="ltr" className="strong">{me.email}</bdi></p>
        {me.pendingEmail ? (
          <div className="stack tight">
            <p className="notice">{fill(x.sign.pendingChange, { email: me.pendingEmail })}</p>
            <CodeForm resendIn={0} onVerified={() => run(async () => x.sign.emailChanged)} />
            <button type="button" className="link start" onClick={() => run(async () => { await api.cancelEmailChange(); return ''; })}>{x.sign.cancelChange}</button>
          </div>
        ) : (
          <form className="stack tight" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.setEmail(email.trim(), pw); setEmail(''); setPw(''); return ''; }); }}>
            <label className="field"><span>{x.sign.newEmail}</span><input type="email" dir="ltr" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
            <label className="field"><span>{x.sign.currentPassword}</span><input type="password" dir="ltr" autoComplete="current-password" required value={pw} onChange={(e) => setPw(e.target.value)} /></label>
            <button className="btn small start">{x.sign.changeEmailDo}</button>
          </form>
        )}
        <form className="stack tight" onSubmit={(e) => { e.preventDefault(); run(async () => { await api.changePassword(cur, next); setCur(''); setNext(''); return x.auth.passwordChanged; }); }}>
          <label className="field"><span>{x.auth.currentPassword}</span><input type="password" dir="ltr" autoComplete="current-password" required value={cur} onChange={(e) => setCur(e.target.value)} /></label>
          <label className="field"><span>{x.auth.newPassword}</span><input type="password" dir="ltr" autoComplete="new-password" required minLength={8} value={next} onChange={(e) => setNext(e.target.value)} /></label>
          <button className="btn small start">{x.auth.changePassword}</button>
        </form>
        {msg && <p className={`notice ${msg.ok ? '' : 'error'}`} role="status">{msg.text}</p>}
        {out
          ? <ConfirmBox title={x.auth.logoutConfirm} action={x.auth.logout} danger onCancel={() => setOut(false)} onConfirm={async () => { await api.logout().catch(() => undefined); await reload(); }} />
          : <button className="btn danger" onClick={() => setOut(true)}>{x.auth.logout}</button>}
      </div>
    </details>
  );
}

function Details({ p, vis }: { p: Me | PublicProfile; vis?: Record<string, boolean> }) {
  const x = useX();
  const h = (k: string) => (vis ? !vis[k] : false);
  return (
    <dl className="card plist">
      <div className="prow"><dt>{x.profile.level}</dt><dd>{p.level ? <LevelBadge level={p.level.level} /> : <span className="muted">{x.profile.noLevel}</span>}{h('level') && <span className="pill quiet">{x.profile.hidden}</span>}</dd></div>
      <Row label={x.profile.city} value={p.city} hidden={h('city')} />
      <Row label={x.profile.hand} value={p.hand ? x.profile.hands[p.hand] : null} hidden={h('hand')} />
      <Row label={x.profile.style} value={p.style ? x.profile.styles[p.style] : null} hidden={h('style')} />
      {(vis || p.age !== null) && <Row label={x.profile.age} value={p.age ? String(p.age) : null} hidden={h('age')} />}
      {(vis || p.gender !== null) && <Row label={x.profile.gender} value={p.gender ? x.profile.genders[p.gender] : null} hidden={h('gender')} />}
      {(vis || p.courts !== null) && <Row label={x.profile.courts} value={p.courts?.length ? p.courts.map((c) => c.name).join(', ') : null} hidden={h('courts')} />}
      {(vis || p.videoCount !== null) && <Row label={x.profile.videoCount} value={String(p.videoCount ?? 0)} hidden={h('videoCount')} />}
    </dl>
  );
}

const LockIcon = () => (
  <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><rect x="5" y="11" width="14" height="9" rx="2" /><path d="M8 11V8a4 4 0 0 1 8 0v3" /></svg>
);

/** Posts, followers, following. The two lists are links only when the viewer may open them. */
function Counts({ username, counts, links }: { username: string; counts: { followers: number; following: number; posts: number }; links: boolean }) {
  const x = useX();
  const u = encodeURIComponent(username);
  const cell = (n: number, label: string, href?: string) => {
    const inner = <><b dir="ltr">{n}</b><span>{label}</span></>;
    return <li>{href ? <a className="stat" href={href}>{inner}</a> : <span className="stat">{inner}</span>}</li>;
  };
  return (
    <ul className="stats">
      {cell(counts.posts, x.social.posts)}
      {cell(counts.followers, x.social.followers, links ? `#/u/${u}/followers` : undefined)}
      {cell(counts.following, x.social.following, links ? `#/u/${u}/following` : undefined)}
    </ul>
  );
}

/** Change or remove my profile picture. The chosen file is cropped and resized on the device before it is sent. */
function AvatarEditor({ me }: { me: Me }) {
  const t = useT();
  const x = useX();
  const { reload } = useMe();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setErr(null);
    setBusy(true);
    try {
      let image: Blob;
      try { image = await resizeAvatar(file); } catch { setErr(x.social.photoErrors.unreadable); return; }
      await api.uploadAvatar(image);
      await reload();
    } catch (e) { setErr(errText(e, x.social.photoErrors, t.errors)); } finally { setBusy(false); if (input.current) input.current.value = ''; }
  };
  const remove = async () => {
    setBusy(true);
    setErr(null);
    try { await api.removeAvatar(); await reload(); setRemoving(false); } catch (e) { setRemoving(false); setErr(errText(e, x.social.photoErrors, t.errors)); } finally { setBusy(false); }
  };
  return (
    <div className="stack tight">
      <div className="row">
        <input ref={input} type="file" accept="image/*" className="vh" tabIndex={-1} aria-hidden onChange={(e) => pick(e.target.files?.[0])} />
        <button type="button" className="btn small tap" disabled={busy} onClick={() => input.current?.click()}>{me.avatarUrl ? x.social.changePhoto : x.social.addPhoto}</button>
        {me.avatarUrl && !removing && <button type="button" className="btn small tap" disabled={busy} onClick={() => setRemoving(true)}>{x.social.removePhoto}</button>}
      </div>
      {busy && !removing && <p className="muted small" role="status">{x.social.photoUploading}</p>}
      {removing && <ConfirmBox title={x.social.removePhotoTitle} action={x.social.removePhoto} danger busy={busy} onConfirm={remove} onCancel={() => setRemoving(false)}><p className="small">{x.social.removePhotoBody}</p></ConfirmBox>}
      {err && <p className="notice error" role="alert">{err}</p>}
    </div>
  );
}

export function Profile({ edit }: { edit?: boolean }) {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  const [editing, setEditing] = useState(false);
  if (!me) return <p className="muted">{t.loading}</p>;
  if (!me.registered) return <><h1>{x.profile.title}</h1><AuthCard /></>;
  // #/profile/edit opens the editor directly (the settings link to the per-field visibility controls)
  if (edit || editing) return <EditProfile me={me} onDone={() => (edit ? location.replace('#/profile') : setEditing(false))} />;
  const requests = me.social.requests;
  return (
    <>
      <header className="phead">
        <Avatar name={me.displayName} url={me.avatarUrl} />
        <div className="grow">
          <h1 dir="auto">{me.displayName}</h1>
          <p className="muted"><bdi dir="ltr">@{me.username}</bdi>{me.isPrivate && <span className="pill quiet lock"><LockIcon />{x.social.privateBadge}</span>}</p>
        </div>
      </header>
      <AvatarEditor me={me} />
      {me.username && <Counts username={me.username} counts={me.social} links />}
      {requests > 0 && (
        <p className="notice">{requests === 1 ? x.social.requestsNotice1 : fill(x.social.requestsNotice, { n: requests })} <a className="link tapline" href="#/settings/requests">{x.social.requestsOpen}</a></p>
      )}
      <div className="row">
        <button className="btn primary grow" onClick={() => setEditing(true)}>{x.profile.edit}</button>
        <a className="btn" href="#/settings">{x.social.settings}</a>
      </div>
      <MyReelSection />
      <Details p={me} vis={me.visibility} />
      {!me.level && <a className="btn" href="#/level">{x.level.cta}</a>}
      <AccountSection me={me} />
    </>
  );
}

const REASONS: ReportReason[] = ['abuse', 'privacy', 'spam', 'other'];

function ReportUser({ username, name, onDone }: { username: string; name: string; onDone: (sent: boolean) => void }) {
  const t = useT();
  const x = useX();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => { ref.current?.focus(); ref.current?.scrollIntoView({ block: 'nearest' }); }, []);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!reason) { setErr(x.social.reportPick); return; }
    setBusy(true);
    setErr(null);
    try { await api.report('user', username, reason, note.trim()); onDone(true); } catch (e2) { setErr(errText(e2, x.social.errors, t.errors)); setBusy(false); }
  };
  return (
    <form ref={ref} tabIndex={-1} className="card stack tight confirmbox" aria-label={fill(x.social.reportTitle, { name })} onSubmit={send} onKeyDown={(e) => { if (e.key === 'Escape') onDone(false); }}>
      <b dir="auto">{fill(x.social.reportTitle, { name })}</b>
      <p className="muted small">{x.social.reportHint}</p>
      <div className="stack tight" role="group" aria-label={x.social.report}>
        {REASONS.map((r) => (
          <button type="button" key={r} className={`btn pickbtn ${reason === r ? 'sel' : ''}`} aria-pressed={reason === r} onClick={() => { setReason(r); setErr(null); }}>{x.social.reasons[r]}</button>
        ))}
      </div>
      <label className="field"><span>{x.social.reportNote}</span><textarea dir="auto" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {err && <p className="notice error" role="alert">{err}</p>}
      <div className="row">
        <button className="btn primary tap" disabled={busy}>{x.social.reportSend}</button>
        <button type="button" className="btn tap" disabled={busy} onClick={() => onDone(false)}>{t.cancel}</button>
      </div>
    </form>
  );
}

function UserPosts({ username }: { username: string }) {
  const t = useT();
  const x = useX();
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async (cursor: string | null) => {
    setBusy(true);
    try {
      const r = await api.feed(cursor, username);
      setPosts((old) => (!cursor || !old ? r.posts : [...old, ...r.posts.filter((p) => !old.some((o) => o.id === p.id))]));
      setNext(r.next);
      setErr(null);
    } catch (e) { setErr(errText(e, {}, t.errors)); } finally { setBusy(false); }
  }, [username, t]);
  useEffect(() => { load(null); }, [load]);
  const patch = (p: Post) => setPosts((old) => old?.map((o) => (o.id === p.id ? p : o)) ?? null);
  return (
    <section className="stack" aria-labelledby="user-posts">
      <h2 id="user-posts">{x.social.postsTitle}</h2>
      {err && <p className="notice error" role="alert">{err} <button className="btn small tap" onClick={() => load(null)}>{t.retry}</button></p>}
      {!posts && !err && <p className="muted">{t.loading}</p>}
      {posts && posts.length === 0 && <p className="emptybox">{x.social.noPosts}</p>}
      {posts && posts.length > 0 && <div className="feedlist">{posts.map((p) => <PostCard key={p.id} post={p} onChange={patch} />)}</div>}
      {next && <button className="btn" disabled={busy} onClick={() => load(next)}>{x.social.morePosts}</button>}
    </section>
  );
}

type Ask = 'unfollow' | 'withdraw' | 'block' | 'unblock' | 'report';

export function UserPage({ username }: { username: string }) {
  const t = useT();
  const x = useX();
  const s = x.social;
  const [p, setP] = useState<PublicProfile | null>(null);
  const [err, setErr] = useState<{ text: string; gone: boolean } | null>(null);
  const [ask, setAsk] = useState<Ask | null>(null);
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const load = useCallback(async () => {
    try { setP(await api.publicProfile(username)); setErr(null); } catch (e) {
      const gone = e instanceof ApiError && e.status === 404;
      if (gone) setP(null);
      setErr({ gone, text: gone ? x.profile.notFound : errText(e, s.errors, t.errors) });
    }
  }, [username, x, s, t]);
  useEffect(() => { load(); }, [username]);
  if (!p) {
    if (err) return <p className="notice error" role="alert">{err.text} {!err.gone && <button className="btn small tap" onClick={load}>{t.retry}</button>}</p>;
    return <p className="muted">{t.loading}</p>;
  }
  const name = p.displayName;
  const run = async (f: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    setNote(null);
    try { await f(); if (done) setNote({ ok: true, text: done }); await load(); } catch (e) { setNote({ ok: false, text: errText(e, s.errors, t.errors) }); } finally { setBusy(false); setAsk(null); }
  };
  const closeAsk = () => setAsk(null);
  const follow = p.following === 'active'
    ? <button className="btn" aria-expanded={ask === 'unfollow'} disabled={busy} onClick={() => setAsk('unfollow')}>{s.followingNow}</button>
    : p.following === 'pending'
      ? <button className="btn" aria-expanded={ask === 'withdraw'} disabled={busy} onClick={() => setAsk('withdraw')}>{s.requested}</button>
      : <button className="btn primary" disabled={busy} onClick={() => run(() => api.follow(p.username, true))}>{p.followsMe ? s.followBack : s.follow}</button>;
  return (
    <>
      <header className="phead">
        <Avatar name={name} url={p.avatarUrl} />
        <div className="grow">
          <h1 dir="auto">{name}</h1>
          <p className="muted"><bdi dir="ltr">@{p.username}</bdi>
            {p.isPrivate && <span className="pill quiet lock"><LockIcon />{s.privateBadge}</span>}
            {!p.isMe && p.followsMe && <span className="pill quiet">{s.followsYou}</span>}
          </p>
        </div>
      </header>
      {p.reel && !p.blockedByMe && <ProfileReelCard reel={p.reel} name={name} />}
      <Counts username={p.username} counts={p.counts} links={p.canSeePosts && !p.blockedByMe} />
      {p.isMe ? <p className="muted small">{x.profile.publicNote}</p> : (
        <>
          <div className="row" onKeyDown={(e) => { if (e.key === 'Escape' && menu) { setMenu(false); moreBtn.current?.focus(); } }}>
            {!p.blockedByMe && follow}
            {!p.blockedByMe && <a className="btn" href={`#/chat/to/${encodeURIComponent(p.username)}`}>{x.chat.message}</a>}
            <button ref={moreBtn} type="button" className="btn" aria-expanded={menu} aria-controls="user-more" onClick={() => setMenu(!menu)}>{s.more}</button>
          </div>
          {menu && (
            <ul id="user-more" className="convlist menulist" aria-label={s.more} onKeyDown={(e) => { if (e.key === 'Escape') { setMenu(false); moreBtn.current?.focus(); } }}>
              <li><button type="button" className="convrow menuitem" onClick={() => { setMenu(false); setAsk(p.blockedByMe ? 'unblock' : 'block'); }}>{p.blockedByMe ? s.unblock : s.block}</button></li>
              <li><button type="button" className="convrow menuitem danger" onClick={() => { setMenu(false); setAsk('report'); }}>{s.report}</button></li>
            </ul>
          )}
          {ask === 'unfollow' && <ConfirmBox title={fill(s.unfollowTitle, { name })} action={s.unfollowDo} danger busy={busy} onCancel={closeAsk} onConfirm={() => run(() => api.follow(p.username, false))}><p className="small">{s.unfollowBody}</p></ConfirmBox>}
          {ask === 'withdraw' && <ConfirmBox title={s.withdrawTitle} action={s.withdrawDo} busy={busy} onCancel={closeAsk} onConfirm={() => run(() => api.follow(p.username, false))}><p className="small">{s.withdrawBody}</p></ConfirmBox>}
          {ask === 'block' && (
            <ConfirmBox title={fill(s.blockTitle, { name })} action={s.blockDo} danger busy={busy} onCancel={closeAsk} onConfirm={() => run(() => api.block(p.username, true))}>
              <ul className="small plainlist">{s.blockBody.map((line) => <li key={line}>{line}</li>)}</ul>
            </ConfirmBox>
          )}
          {ask === 'unblock' && <ConfirmBox title={fill(s.unblockTitle, { name })} action={s.unblock} busy={busy} onCancel={closeAsk} onConfirm={() => run(() => api.block(p.username, false))}><p className="small">{s.unblockBody}</p></ConfirmBox>}
          {ask === 'report' && <ReportUser username={p.username} name={name} onDone={(sent) => { setAsk(null); if (sent) setNote({ ok: true, text: s.reported }); }} />}
          {note && <p className={`notice ${note.ok ? '' : 'error'}`} role={note.ok ? 'status' : 'alert'}>{note.text}</p>}
        </>
      )}
      {p.blockedByMe ? (
        <div className="card stack tight">
          <p className="strong">{s.blockedByMe}</p>
          {ask !== 'unblock' && <button className="btn start" disabled={busy} onClick={() => setAsk('unblock')}>{s.unblock}</button>}
        </div>
      ) : p.restricted || !p.canSeePosts ? (
        <div className="card restricted"><span className="lockbig" aria-hidden><LockIcon /></span><p>{s.restricted}</p></div>
      ) : (
        <>
          <Details p={p} />
          <UserPosts key={p.username} username={p.username} />
        </>
      )}
    </>
  );
}

/** #/u/<username>/followers and /following. On my own followers list each row can be removed. */
export function UserList({ username, kind }: { username: string; kind: 'followers' | 'following' }) {
  const t = useT();
  const x = useX();
  const s = x.social;
  const { me, reload } = useMe();
  const mine = !!me?.username && me.username.toLowerCase() === username.toLowerCase();
  const [list, setList] = useState<ListedUser[] | null>(null);
  const [err, setErr] = useState<{ text: string; retry: boolean } | null>(null);
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setList((await api.userList(username, kind)).users); setErr(null); } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setErr(code === 'private_profile' ? { text: s.listPrivate, retry: false } : e instanceof ApiError && e.status === 404 ? { text: x.profile.notFound, retry: false } : { text: errText(e, s.errors, t.errors), retry: true });
    }
  }, [username, kind, s, x, t]);
  useEffect(() => { load(); }, [username, kind]);
  const remove = async (u: ListedUser) => {
    setBusy(true);
    setNote(null);
    try {
      await api.removeFollower(u.username);
      setList((old) => old?.filter((o) => o.username !== u.username) ?? null);
      reload();
    } catch (e) { setNote(errText(e, s.errors, t.errors)); } finally { setBusy(false); setAsk(null); }
  };
  const at = `@${username}`;
  const title = mine ? (kind === 'followers' ? s.myFollowersTitle : s.myFollowingTitle) : fill(kind === 'followers' ? s.followersTitle : s.followingTitle, { name: at });
  const empty = mine ? (kind === 'followers' ? s.myNoFollowers : s.myNoFollowing) : kind === 'followers' ? s.noFollowers : s.noFollowing;
  return (
    <>
      <h1 dir="auto">{title}</h1>
      <div className="segs fit" role="group">
        <a className={`seg tap ${kind === 'followers' ? 'on' : ''}`} aria-current={kind === 'followers' ? 'page' : undefined} href={`#/u/${encodeURIComponent(username)}/followers`}>{s.followers}</a>
        <a className={`seg tap ${kind === 'following' ? 'on' : ''}`} aria-current={kind === 'following' ? 'page' : undefined} href={`#/u/${encodeURIComponent(username)}/following`}>{s.following}</a>
      </div>
      {err && <p className={`notice ${err.retry ? 'error' : ''}`} role="alert">{err.text} {err.retry && <button className="btn small tap" onClick={load}>{t.retry}</button>}</p>}
      {!list && !err && <p className="muted">{t.loading}</p>}
      {note && <p className="notice error" role="alert">{note}</p>}
      {list && list.length === 0 && <p className="emptybox">{empty}</p>}
      {list && list.length > 0 && (
        <ul className="convlist">
          {list.map((u) => (
            <li key={u.username}>
              <div className="personrow">
                <a className="convrow" href={`#/u/${encodeURIComponent(u.username)}`}>
                  <Avatar sm name={u.name} url={u.avatarUrl} />
                  <span className="grow"><b dir="auto">{u.name}{u.isMe && <span className="pill quiet">{s.you}</span>}</b><span className="muted small"><bdi dir="ltr">@{u.username}</bdi></span></span>
                </a>
                {mine && kind === 'followers' && ask !== u.username && <button type="button" className="btn small tap" disabled={busy} onClick={() => setAsk(u.username)}>{s.removeFollower}</button>}
              </div>
              {ask === u.username && (
                <div className="inrow">
                  <ConfirmBox title={fill(s.removeTitle, { name: u.name })} action={s.removeDo} danger busy={busy} onCancel={() => setAsk(null)} onConfirm={() => remove(u)}><p className="small">{s.removeBody}</p></ConfirmBox>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
