// Settings and the screens that hang off it: follow requests, blocked accounts, signed-in devices,
// account deletion, support and the legal drafts.
import { FormEvent, ReactNode, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { api, ApiError, FollowRequest, LegalDoc, SessionItem } from '../api';
import { Avatar, ConfirmBox } from '../components/Avatar';
import { Wordmark } from '../components/Nav';
import { fill, I18n, Locale, setLocale, useT } from '../i18n';
import { errText, useMe } from '../me';
import { deviceLabel, reduceMotion, setReduceMotion } from '../prefs';
import { useX } from '../strings';
import { AccountSection } from './Profile';

const Chevron = () => (
  <svg className="chev" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 5l7 7-7 7" /></svg>
);

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="stack tight" aria-labelledby={id}>
      <h2 id={id}>{title}</h2>
      <ul className="convlist">{children}</ul>
    </section>
  );
}

function LinkRow({ href, label, count, danger }: { href: string; label: string; count?: number; danger?: boolean }) {
  return (
    <li>
      <a className={`convrow setrow ${danger ? 'danger' : ''}`} href={href}>
        <span className="grow"><b>{label}</b></span>
        {!!count && <span className="count" dir="ltr">{count > 99 ? '99+' : count}</span>}
        <Chevron />
      </a>
    </li>
  );
}

/** A real on/off switch: a button with role="switch", labelled by the row text. */
function SwitchRow({ label, hint, checked, busy, onChange }: { label: string; hint?: string; checked: boolean; busy?: boolean; onChange: (v: boolean) => void }) {
  const id = useId();
  return (
    <div className="setrow static">
      <span className="grow"><b id={id}>{label}</b>{hint && <span className="muted small" id={`${id}h`}>{hint}</span>}</span>
      <button type="button" role="switch" className="switch" aria-checked={checked} aria-labelledby={id} aria-describedby={hint ? `${id}h` : undefined} disabled={busy} onClick={() => onChange(!checked)}><span className="track" aria-hidden /></button>
    </div>
  );
}

export function Settings() {
  const t = useT();
  const x = useX();
  const s = x.settings;
  const { me, reload } = useMe();
  const { locale } = useContext(I18n);
  const [priv, setPriv] = useState(!!me?.isPrivate);
  const [askPublic, setAskPublic] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [motion, setMotion] = useState(reduceMotion);
  const [out, setOut] = useState(false);
  useEffect(() => { if (me) setPriv(me.isPrivate); }, [me?.isPrivate]);
  if (!me) return <p className="muted">{t.loading}</p>;
  const privacy = async (v: boolean) => {
    setBusy(true);
    setErr(null);
    setPriv(v); // shown at once; put back if the server refuses
    try { const r = await api.setPrivacy(v); setPriv(r.isPrivate); await reload(); } catch (e) { setPriv(!v); setErr(errText(e, {}, t.errors)); } finally { setBusy(false); setAskPublic(false); }
  };
  const logout = async () => {
    setBusy(true);
    try { await api.logout(); await reload(); } catch (e) { setErr(errText(e, {}, t.errors)); setBusy(false); setOut(false); }
  };
  const lang = (l: Locale, label: string) => (
    <button type="button" className={`seg tap ${locale === l ? 'on' : ''}`} aria-pressed={locale === l} lang={l} onClick={() => setLocale(l)}>{label}</button>
  );
  const mine = me.username ? `#/u/${encodeURIComponent(me.username)}/followers` : '#/profile';
  return (
    <>
      <h1>{s.title}</h1>
      <Group title={s.account}>
        <LinkRow href="#/profile" label={s.editProfile} />
        <LinkRow href="#/settings/account" label={s.emailPassword} />
        <LinkRow href="#/settings/sessions" label={s.sessions} />
      </Group>
      <Group title={s.privacy}>
        <li>
          <SwitchRow label={s.privateProfile} hint={s.privateHint} checked={priv} busy={busy} onChange={(v) => (v ? privacy(true) : setAskPublic(true))} />
          {askPublic && (
            <div className="inrow">
              <ConfirmBox title={s.publicTitle} action={s.publicDo} busy={busy} onCancel={() => setAskPublic(false)} onConfirm={() => privacy(false)}>
                <p className="small">{s.publicBody} {s.publicBodyRequests}</p>
              </ConfirmBox>
            </div>
          )}
        </li>
        <LinkRow href="#/profile/edit" label={s.whoSees} />
        <LinkRow href="#/settings/requests" label={s.requests} count={me.social.requests} />
        <LinkRow href={mine} label={s.myFollowers} />
      </Group>
      {err && <p className="notice error" role="alert">{err}</p>}
      <Group title={s.safety}>
        <LinkRow href="#/settings/blocked" label={s.blocked} />
      </Group>
      <Group title={s.prefs}>
        <li>
          <div className="setrow static">
            <span className="grow"><b id="set-lang">{s.language}</b></span>
            <div className="segs fit langs" role="group" aria-labelledby="set-lang">{lang('he', 'עברית')}{lang('en', 'English')}</div>
          </div>
        </li>
        <li><SwitchRow label={`${s.a11y}: ${s.reduceMotion}`} hint={s.reduceMotionHint} checked={motion} onChange={(v) => { setReduceMotion(v); setMotion(v); }} /></li>
        <li><div className="setrow static"><span className="grow"><b>{s.notifications}</b><span className="muted small">{s.notificationsNote}</span></span></div></li>
      </Group>
      <Group title={s.help}>
        <LinkRow href="#/settings/support" label={s.support} />
        {(['terms', 'privacy', 'community', 'accessibility'] as LegalDoc[]).map((d) => <LinkRow key={d} href={`#/settings/legal/${d}`} label={s.legal[d]} />)}
      </Group>
      <Group title={s.danger}>
        <LinkRow href="#/settings/delete" label={s.deleteAccount} danger />
      </Group>
      {out
        ? <ConfirmBox title={s.logoutTitle} action={s.logout} danger busy={busy} onCancel={() => setOut(false)} onConfirm={logout}><p className="small">{s.logoutBody}</p></ConfirmBox>
        : <button type="button" className="btn danger" onClick={() => setOut(true)}>{s.logout}</button>}
    </>
  );
}

/** E-mail and password: the same section the profile page offers, opened. */
export function AccountPage() {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  if (!me) return <p className="muted">{t.loading}</p>;
  return (
    <>
      <h1>{x.settings.emailPassword}</h1>
      <AccountSection me={me} open />
    </>
  );
}

// ---- follow requests ------------------------------------------------------------------------------
export function RequestsPage() {
  const t = useT();
  const x = useX();
  const s = x.settings;
  const { reload } = useMe();
  const [list, setList] = useState<FollowRequest[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setList((await api.followRequests()).requests); setErr(null); } catch (e) { setErr(errText(e, x.social.errors, t.errors)); }
  }, [x, t]);
  useEffect(() => { load(); }, []);
  const answer = async (r: FollowRequest, accept: boolean) => {
    const before = list;
    setErr(null);
    setList((old) => old?.filter((o) => o.username !== r.username) ?? null); // optimistic: the row goes at once
    try { await api.answerFollowRequest(r.username, accept); reload(); } catch (e) {
      if (e instanceof ApiError && e.status === 404) { reload(); return; } // already answered or withdrawn: nothing to put back
      setList((cur) => (cur && before ? before.filter((o) => o.username === r.username || cur.some((c) => c.username === o.username)) : cur));
      setErr(errText(e, x.social.errors, t.errors));
    }
  };
  return (
    <>
      <h1>{s.requestsTitle}</h1>
      <p className="muted">{s.requestsHint}</p>
      {err && <p className="notice error" role="alert">{err} {!list && <button className="btn small tap" onClick={load}>{t.retry}</button>}</p>}
      {!list && !err && <p className="muted">{t.loading}</p>}
      {list && list.length === 0 && <p className="emptybox">{s.noRequests}</p>}
      {list && list.length > 0 && (
        <ul className="convlist" aria-live="polite">
          {list.map((r) => (
            <li key={r.username}>
              <div className="personrow">
                <a className="convrow" href={`#/u/${encodeURIComponent(r.username)}`}>
                  <Avatar sm name={r.name} url={r.avatarUrl} />
                  <span className="grow"><b dir="auto">{r.name}</b><span className="muted small"><bdi dir="ltr">@{r.username}</bdi></span></span>
                </a>
                <button type="button" className="btn small tap primary" onClick={() => answer(r, true)}>{s.accept}</button>
                <button type="button" className="btn small tap" onClick={() => answer(r, false)}>{s.decline}</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---- blocked accounts ------------------------------------------------------------------------------
export function BlockedPage() {
  const t = useT();
  const x = useX();
  const s = x.settings;
  const [list, setList] = useState<{ username: string; name: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ask, setAsk] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setList((await api.blocks()).blocked); setErr(null); } catch (e) { setErr(errText(e, x.social.errors, t.errors)); }
  }, [x, t]);
  useEffect(() => { load(); }, []);
  const unblock = async (username: string) => {
    setBusy(true);
    setErr(null);
    try { await api.block(username, false); setList((old) => old?.filter((o) => o.username !== username) ?? null); } catch (e) { setErr(errText(e, x.social.errors, t.errors)); } finally { setBusy(false); setAsk(null); }
  };
  return (
    <>
      <h1>{s.blockedTitle}</h1>
      {err && <p className="notice error" role="alert">{err} {!list && <button className="btn small tap" onClick={load}>{t.retry}</button>}</p>}
      {!list && !err && <p className="muted">{t.loading}</p>}
      {list && list.length === 0 && <p className="emptybox">{s.noBlocked}</p>}
      {list && list.length > 0 && (
        <ul className="convlist">
          {list.map((u) => (
            <li key={u.username}>
              <div className="personrow">
                <span className="convrow static">
                  <Avatar sm name={u.name} />
                  <span className="grow"><b dir="auto">{u.name}</b><span className="muted small"><bdi dir="ltr">@{u.username}</bdi></span></span>
                </span>
                {ask !== u.username && <button type="button" className="btn small tap" disabled={busy} onClick={() => setAsk(u.username)}>{x.social.unblock}</button>}
              </div>
              {ask === u.username && (
                <div className="inrow">
                  <ConfirmBox title={fill(x.social.unblockTitle, { name: u.name })} action={x.social.unblock} busy={busy} onCancel={() => setAsk(null)} onConfirm={() => unblock(u.username)}><p className="small">{x.social.unblockBody}</p></ConfirmBox>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// ---- signed-in devices -----------------------------------------------------------------------------
export function SessionsPage() {
  const t = useT();
  const x = useX();
  const s = x.settings;
  const { locale } = useContext(I18n);
  const [list, setList] = useState<SessionItem[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ask, setAsk] = useState<number | 'others' | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const load = useCallback(async () => {
    try { setList((await api.sessions()).sessions); setErr(null); } catch (e) { setErr(errText(e, {}, t.errors)); }
  }, [t]);
  useEffect(() => { load(); }, []);
  const end = async (id: number | 'others') => {
    setBusy(true);
    setErr(null);
    setNote(null);
    try {
      await api.endSession(id);
      setList((old) => old?.filter((o) => (id === 'others' ? o.current : o.id !== id)) ?? null);
      if (id === 'others') setNote(s.endOthersDone);
    } catch (e) { setErr(errText(e, {}, t.errors)); } finally { setBusy(false); setAsk(null); }
  };
  const when = (ms: number) => new Date(ms).toLocaleString(locale === 'he' ? 'he-IL' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  const name = (d: SessionItem) => deviceLabel(d.label) ?? s.unknownDevice;
  const sorted = list ? [...list].sort((a, b) => Number(b.current) - Number(a.current) || b.lastSeenAt - a.lastSeenAt) : null;
  const others = sorted?.filter((d) => !d.current) ?? [];
  return (
    <>
      <h1>{s.sessionsTitle}</h1>
      <p className="muted">{s.sessionsHint}</p>
      {err && <p className="notice error" role="alert">{err} {!list && <button className="btn small tap" onClick={load}>{t.retry}</button>}</p>}
      {note && <p className="notice" role="status">{note}</p>}
      {!sorted && !err && <p className="muted">{t.loading}</p>}
      {sorted && (
        <ul className="convlist">
          {sorted.map((d) => (
            <li key={d.id}>
              <div className="personrow">
                <span className="convrow static">
                  <span className="grow">
                    <b><bdi dir="ltr">{name(d)}</bdi>{d.current && <span className="pill good">{s.thisDevice}</span>}</b>
                    <span className="muted small">{fill(s.lastSeen, { t: when(d.lastSeenAt) })}</span>
                    <span className="muted small">{fill(s.signedIn, { t: when(d.createdAt) })}</span>
                  </span>
                </span>
                {!d.current && ask !== d.id && <button type="button" className="btn small tap" disabled={busy} onClick={() => setAsk(d.id)}>{s.endSession}</button>}
              </div>
              {ask === d.id && (
                <div className="inrow">
                  <ConfirmBox title={fill(s.endSessionTitle, { name: name(d) })} action={s.endSession} danger busy={busy} onCancel={() => setAsk(null)} onConfirm={() => end(d.id)}><p className="small">{s.endSessionBody}</p></ConfirmBox>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {sorted && others.length === 0 && <p className="muted small">{s.onlyThis}</p>}
      {sorted && <p className="muted small">{s.currentHint}</p>}
      {others.length > 0 && (ask === 'others'
        ? <ConfirmBox title={s.endOthersTitle} action={s.endOthers} danger busy={busy} onCancel={() => setAsk(null)} onConfirm={() => end('others')}><p className="small">{s.endOthersBody}</p></ConfirmBox>
        : <button type="button" className="btn danger" disabled={busy} onClick={() => setAsk('others')}>{s.endOthers}</button>)}
    </>
  );
}

// ---- account deletion -------------------------------------------------------------------------------
export function DeleteAccount() {
  const t = useT();
  const x = useX();
  const s = x.settings;
  const { me } = useMe();
  const [info, setInfo] = useState<{ enabled: boolean; posts: number; videos: number } | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  const load = useCallback(async () => {
    try { setInfo(await api.deletionInfo()); setLoadErr(null); } catch (e) { setLoadErr(errText(e, s.deleteErrors, t.errors)); }
  }, [s, t]);
  useEffect(() => { load(); }, []);
  // each step starts at its heading, for screen readers and keyboards
  useEffect(() => { if (step > 1) head.current?.focus(); }, [step]);
  if (!me) return <p className="muted">{t.loading}</p>;
  const username = me.username ?? '';
  const matches = !!username && typed.trim() === username;
  const remove = async (e: FormEvent) => {
    e.preventDefault();
    if (!matches || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await api.deleteAccount(password, typed.trim());
      dispatchEvent(new Event('mpc-account-deleted')); // App shows the last screen, then the entry screen
    } catch (e2) {
      const code = e2 instanceof ApiError ? e2.code : '';
      setErr(errText(e2, s.deleteErrors, t.errors));
      if (code === 'bad_credentials') { setPassword(''); setStep(2); } // the password is asked again
      if (code === 'deletion_disabled') { setInfo((o) => (o ? { ...o, enabled: false } : o)); setStep(1); }
      setBusy(false);
    }
  };
  const stepLine = <p className="muted small">{fill(s.deleteStep, { n: step })}</p>;
  return (
    <>
      <h1>{s.deleteTitle}</h1>
      {loadErr && <p className="notice error" role="alert">{loadErr} <button className="btn small tap" onClick={load}>{t.retry}</button></p>}
      {!info && !loadErr && <p className="muted">{t.loading}</p>}
      {info && step === 1 && (
        <div className="stack">
          {stepLine}
          <div className="card stack tight">
            <h2>{s.deleteWhat}</h2>
            <ul className="plainlist">
              <li>{fill(s.deleteItems.content, { posts: info.posts, videos: info.videos })}</li>
              <li>{s.deleteItems.social}</li>
              <li>{s.deleteItems.links}</li>
              <li>{s.deleteItems.messages}</li>
              <li><b>{s.deleteItems.final}</b></li>
            </ul>
          </div>
          {err && <p className="notice error" role="alert">{err}</p>}
          {info.enabled
            ? <div className="row"><button type="button" className="btn danger" onClick={() => { setErr(null); setStep(2); }}>{s.deleteContinue}</button><a className="btn" href="#/settings">{t.cancel}</a></div>
            : <><p className="notice" role="status">{s.deleteDisabled}</p><a className="btn start" href="#/settings">{t.back}</a></>}
        </div>
      )}
      {info && step === 2 && (
        <form className="stack" onSubmit={(e) => { e.preventDefault(); if (password) { setErr(null); setStep(3); } }}>
          {stepLine}
          <h2 ref={head} tabIndex={-1}>{s.deletePasswordTitle}</h2>
          <p className="muted">{s.deletePasswordHint}</p>
          {err && <p className="notice error" role="alert">{err}</p>}
          <label className="field"><span>{s.password}</span><input type="password" dir="ltr" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          <div className="row"><button className="btn primary" disabled={!password}>{t.continue}</button><button type="button" className="btn" onClick={() => { setErr(null); setStep(1); }}>{t.back}</button></div>
        </form>
      )}
      {info && step === 3 && (
        <form className="stack" onSubmit={remove}>
          {stepLine}
          <h2 ref={head} tabIndex={-1}>{s.deleteConfirmTitle}</h2>
          <p className="notice error">{s.deleteItems.final}</p>
          <label className="field">
            <span>{fill(s.deleteTypeUsername, { username: '' })}<bdi dir="ltr" className="strong">{username}</bdi></span>
            <input dir="ltr" autoComplete="off" autoCapitalize="none" autoCorrect="off" spellCheck={false} aria-label={s.username} value={typed} onChange={(e) => setTyped(e.target.value)} />
          </label>
          {err && <p className="notice error" role="alert">{err}</p>}
          <button className="btn danger on" disabled={!matches || busy}>{busy ? s.deleting : s.deleteDo}</button>
          <div className="row"><button type="button" className="btn" disabled={busy} onClick={() => { setErr(null); setStep(2); }}>{t.back}</button><a className="btn" href="#/settings">{t.cancel}</a></div>
        </form>
      )}
    </>
  );
}

/** The last screen after the account was deleted. Rendered by App outside the signed-in shell. */
export function Goodbye({ onDone }: { onDone: () => void }) {
  const t = useT();
  const x = useX();
  const head = useRef<HTMLHeadingElement>(null);
  useEffect(() => { head.current?.focus(); }, []);
  return (
    <div className="auth">
      <header className="authtop"><span className="brand" aria-label={t.appName}><Wordmark /></span></header>
      <main className="authbody">
        <h1 ref={head} tabIndex={-1}>{x.settings.deletedTitle}</h1>
        <p>{x.settings.deletedBody}</p>
        <button type="button" className="btn primary" onClick={onDone}>{x.settings.deletedDone}</button>
      </main>
    </div>
  );
}

// ---- support and legal ------------------------------------------------------------------------------
export function SupportPage() {
  const x = useX();
  return (
    <>
      <h1>{x.settings.supportTitle}</h1>
      <p>{x.settings.supportBody}</p>
      <p className="card">{x.settings.supportAddress}</p>
    </>
  );
}

/** `**bold**` only; everything else is plain text. */
function inline(text: string): ReactNode[] {
  return text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part));
}

/** A tiny renderer for the legal drafts: #, ##, ### headings, paragraphs, "- " and "1. " lists, **bold**.
 *  It builds React elements only, so nothing in the file can become markup or script. */
function Markdown({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let para: string[] = [];
  let items: string[] = [];
  let ordered = false;
  const flush = () => {
    if (para.length) { out.push(<p key={out.length} dir="auto">{inline(para.join(' '))}</p>); para = []; }
    if (items.length) {
      const lis = items.map((it, i) => <li key={i} dir="auto">{inline(it)}</li>);
      out.push(ordered ? <ol key={out.length}>{lis}</ol> : <ul key={out.length}>{lis}</ul>);
      items = [];
    }
  };
  for (const raw of text.replace(/\r/g, '').split('\n')) {
    const line = raw.trimEnd();
    const h = /^(#{1,6})\s+(.*)$/.exec(line);
    const li = /^\s*[-*]\s+(.*)$/.exec(line);
    const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (!line.trim() || /^\s*(-{3,}|\*{3,})\s*$/.test(line)) flush();
    else if (h) {
      flush();
      const body = inline(h[2].replace(/\s+#+$/, ''));
      out.push(h[1].length === 1 ? <h1 key={out.length} dir="auto">{body}</h1> : h[1].length === 2 ? <h2 key={out.length} dir="auto">{body}</h2> : <h3 key={out.length} dir="auto">{body}</h3>);
    } else if (li || ol) {
      if (para.length || (items.length && ordered !== !!ol)) flush();
      ordered = !!ol;
      items.push((li ?? ol)![1]);
    } else if (items.length && /^\s+\S/.test(raw)) items[items.length - 1] += ` ${line.trim()}`; // a wrapped list item
    else { if (items.length) flush(); para.push(line.trim()); }
  }
  flush();
  return <div className="legal">{out}</div>;
}

export function LegalPage({ doc }: { doc: LegalDoc }) {
  const t = useT();
  const x = useX();
  const [text, setText] = useState<string | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    try { setText(await api.legal(doc)); } catch (e) { setErr(errText(e, {}, t.errors)); }
  }, [doc, t]);
  useEffect(() => { load(); }, [doc]);
  return (
    <>
      <p className="notice draft" role="note">{x.settings.draftBanner}</p>
      {err && <p className="notice error" role="alert">{err} <button className="btn small tap" onClick={load}>{t.retry}</button></p>}
      {text === undefined && !err && <p className="muted">{t.loading}</p>}
      {text === null && <><h1>{x.settings.legal[doc]}</h1><p className="emptybox">{x.settings.legalUnavailable}</p></>}
      {text && (/^\s*#\s/m.test(text) ? null : <h1>{x.settings.legal[doc]}</h1>)}
      {text && <Markdown text={text} />}
    </>
  );
}
