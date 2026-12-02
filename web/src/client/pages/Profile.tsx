import { FormEvent, useEffect, useState } from 'react';
import { api, Court, Me, PublicProfile } from '../api';
import { fill, useT } from '../i18n';
import { errText, fmtLevel, levelBand, useMe } from '../me';
import { useX } from '../strings';
import { CodeForm } from './Auth';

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

function AccountSection({ me }: { me: Me }) {
  const t = useT();
  const x = useX();
  const { reload } = useMe();
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = async (f: () => Promise<string>) => { try { const text = await f(); await reload(); setMsg(text ? { ok: true, text } : null); } catch (e) { setMsg({ ok: false, text: errText(e, { ...x.auth.errors, ...x.sign.errors }, t.errors) }); } };
  return (
    <details className="card" open={me.pendingEmail ? true : undefined}>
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
        <button className="btn danger" onClick={async () => { if (confirm(x.auth.logoutConfirm)) { await api.logout(); await reload(); } }}>{x.auth.logout}</button>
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

export function Profile() {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  const [editing, setEditing] = useState(false);
  if (!me) return <p className="muted">{t.loading}</p>;
  if (!me.registered) return <><h1>{x.profile.title}</h1><AuthCard /></>;
  if (editing) return <EditProfile me={me} onDone={() => setEditing(false)} />;
  return (
    <>
      <header className="phead">
        <span className="avatar" aria-hidden>{(me.displayName ?? '?').slice(0, 1)}</span>
        <div className="grow"><h1 dir="auto">{me.displayName}</h1><p className="muted"><bdi dir="ltr">@{me.username}</bdi></p></div>
      </header>
      <button className="btn primary" onClick={() => setEditing(true)}>{x.profile.edit}</button>
      <Details p={me} vis={me.visibility} />
      {!me.level && <a className="btn" href="#/level">{x.level.cta}</a>}
      <AccountSection me={me} />
    </>
  );
}

export function UserPage({ username }: { username: string }) {
  const t = useT();
  const x = useX();
  const [p, setP] = useState<PublicProfile | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => { api.publicProfile(username).then(setP).catch(() => setErr(true)); }, [username]);
  if (err) return <p className="notice error">{x.profile.notFound}</p>;
  if (!p) return <p className="muted">{t.loading}</p>;
  return (
    <>
      <header className="phead">
        <span className="avatar" aria-hidden>{p.displayName.slice(0, 1)}</span>
        <div className="grow"><h1 dir="auto">{p.displayName}</h1><p className="muted"><bdi dir="ltr">@{p.username}</bdi></p></div>
      </header>
      {p.isMe ? <p className="muted small">{x.profile.publicNote}</p> : <a className="btn primary start" href={`#/chat/to/${p.username}`}>{x.chat.message}</a>}
      <Details p={p} />
    </>
  );
}
