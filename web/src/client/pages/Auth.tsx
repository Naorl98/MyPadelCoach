// What a visitor sees until they hold a verified session: entry, sign-in, registration, the code screen, and
// the path for older username-only accounts to add an e-mail address.
import { Wordmark } from '../components/Nav';
import { FormEvent, ReactNode, useEffect, useState } from 'react';
import { api, Who } from '../api';
import { fill, useT } from '../i18n';
import { errText } from '../me';
import { useX } from '../strings';

type Props = { who: Exclude<Who, { state: 'verified' }>; invited: boolean; onChange: (w: Who) => void };

function Frame({ children, back }: { children: ReactNode; back?: () => void }) {
  const t = useT();
  return (
    <div className="auth">
      <header className="authtop">
        {back && (
          <button className="backbtn" onClick={back}>
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 5l7 7-7 7" /></svg>
            {t.back}
          </button>
        )}
        <span className="brand" aria-label={t.appName}><Wordmark /></span>
      </header>
      <main className="authbody">{children}</main>
    </div>
  );
}

function Choice<T extends string>({ label, name, value, options, onChange }: { label: string; name: string; value: T | ''; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <fieldset className="pick">
      <legend>{label}</legend>
      <div className="pickrow">
        {options.map(([v, text]) => (
          <label key={v} className={`pickopt ${value === v ? 'on' : ''}`}><input type="radio" name={name} required checked={value === v} onChange={() => onChange(v)} /><span>{text}</span></label>
        ))}
      </div>
    </fieldset>
  );
}

function Entry({ who, invited, go }: { who: Props['who']; invited: boolean; go: (v: 'login' | 'register') => void }) {
  const x = useX();
  const t = useT();
  const n = who.state === 'none' ? who.deviceAnalyses : 0;
  return (
    <div className="auth entry">
      <div className="entryhero">
        <span className="ball big" aria-hidden />
        <h1>{t.appName}</h1>
        <p>{x.sign.tagline}</p>
      </div>
      <main className="entryactions">
        {invited && <p className="notice">{x.sign.invited}</p>}
        {n > 0 && <p className="notice">{fill(x.sign.deviceAnalyses, { n })}</p>}
        <button className="btn primary big" onClick={() => go('login')}>{x.sign.login}</button>
        <button className="btn big" onClick={() => go('register')}>{x.sign.register}</button>
      </main>
    </div>
  );
}

function Login({ who, onChange, back, toRegister }: { who: Props['who']; onChange: Props['onChange']; back: () => void; toRegister: () => void }) {
  const t = useT();
  const x = useX();
  const [legacy, setLegacy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [claim, setClaim] = useState(true);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const n = who.state === 'none' ? who.deviceAnalyses : 0;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { onChange(await api.login({ email: email.trim(), password, claim: claim && n > 0 })); } catch (e2) { setErr(errText(e2, x.sign.errors, t.errors)); setBusy(false); }
  };
  return (
    <Frame back={back}>
      <h1>{x.sign.login}</h1>
      <form className="stack" onSubmit={submit}>
        {legacy
          ? <label className="field"><span>{x.sign.username}</span><input dir="auto" autoCapitalize="none" autoCorrect="off" autoComplete="username" required value={email} onChange={(e) => setEmail(e.target.value)} /><small className="muted">{x.sign.legacyHint}</small></label>
          : <label className="field"><span>{x.sign.email}</span><input type="email" inputMode="email" dir="ltr" autoCapitalize="none" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>}
        <label className="field"><span>{x.sign.password}</span><input type="password" dir="ltr" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></label>
        {n > 0 && <label className="check"><input type="checkbox" checked={claim} onChange={(e) => setClaim(e.target.checked)} /><span>{fill(x.sign.claim, { n })}</span></label>}
        {err && <p className="notice error" role="alert">{err}</p>}
        <button className="btn primary big" disabled={busy}>{x.sign.doLogin}</button>
        {!legacy && <a className="link center" href="#/account/recover">{x.sign.forgot}</a>}
        <button type="button" className="link center" onClick={toRegister}>{x.sign.toRegister}</button>
        <button type="button" className="link center" onClick={() => { setLegacy(!legacy); setEmail(''); setErr(''); }}>{legacy ? x.sign.legacyBack : x.sign.legacyToggle}</button>
      </form>
    </Frame>
  );
}

function Register({ who, onChange, back, toLogin }: { who: Props['who']; onChange: Props['onChange']; back: () => void; toLogin: () => void }) {
  const t = useT();
  const x = useX();
  const [f, setF] = useState({ email: '', password: '', fullName: '', age: '', gender: '' as '' | 'male' | 'female', hand: '' as '' | 'left' | 'right' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { onChange(await api.register({ email: f.email.trim(), password: f.password, fullName: f.fullName.trim(), age: Number(f.age), gender: f.gender, hand: f.hand })); } catch (e2) { setErr(errText(e2, x.sign.errors, t.errors)); setBusy(false); }
  };
  return (
    <Frame back={back}>
      <h1>{x.sign.register}</h1>
      {who.state === 'none' && !who.mailAvailable && <p className="notice error">{x.sign.mailDown}</p>}
      <form className="stack" onSubmit={submit}>
        <label className="field"><span>{x.sign.email}</span><input type="email" inputMode="email" dir="ltr" autoCapitalize="none" autoComplete="email" required maxLength={200} value={f.email} onChange={set('email')} /></label>
        <label className="field"><span>{x.sign.password}</span><input type="password" dir="ltr" autoComplete="new-password" required minLength={8} maxLength={200} value={f.password} onChange={set('password')} /><small className="muted">{x.sign.passwordHint}</small></label>
        <label className="field"><span>{x.sign.fullName}</span><input dir="auto" autoComplete="name" required minLength={2} maxLength={40} value={f.fullName} onChange={set('fullName')} /><small className="muted">{x.sign.fullNameHint}</small></label>
        <label className="field"><span>{x.sign.age}</span><input type="number" inputMode="numeric" required min={8} max={99} value={f.age} onChange={set('age')} /></label>
        <Choice label={x.sign.gender} name="gender" value={f.gender} options={[['male', x.sign.male], ['female', x.sign.female]]} onChange={(v) => setF({ ...f, gender: v })} />
        <Choice label={x.sign.hand} name="hand" value={f.hand} options={[['left', x.sign.left], ['right', x.sign.right]]} onChange={(v) => setF({ ...f, hand: v })} />
        <p className="muted small">{x.sign.privateNote}</p>
        {err && <p className="notice error" role="alert">{err}</p>}
        <button className="btn primary big" disabled={busy}>{x.sign.doRegister}</button>
        <button type="button" className="link center" onClick={toLogin}>{x.sign.toLogin}</button>
      </form>
    </Frame>
  );
}

/** Six digits, one field: works with paste and with the keyboard's one-time-code suggestion. */
export function CodeForm({ onVerified, resendIn, onResent }: { onVerified: (w: Who) => void; resendIn: number; onResent?: (w: Who) => void }) {
  const t = useT();
  const x = useX();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [wait, setWait] = useState(resendIn);
  useEffect(() => setWait(resendIn), [resendIn]);
  useEffect(() => { if (wait <= 0) return; const id = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(id); }, [wait]);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try { onVerified(await api.verifyCode(code)); } catch (e2) { setMsg({ ok: false, text: errText(e2, x.sign.errors, t.errors) }); setCode(''); setBusy(false); }
  };
  const resend = async () => {
    setMsg(null);
    try { const w = await api.resendCode(); setWait(w.state === 'unverified' ? w.resendIn : 60); setMsg({ ok: true, text: x.sign.resent }); onResent?.(w); } catch (e2) { setMsg({ ok: false, text: errText(e2, x.sign.errors, t.errors) }); }
  };
  return (
    <form className="stack" onSubmit={submit}>
      <label className="field"><span>{x.sign.codeLabel}</span>
        <input className="codeinput" dir="ltr" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} />
        <small className="muted">{x.sign.codeHint}</small>
      </label>
      {msg && <p className={`notice ${msg.ok ? '' : 'error'}`} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
      <button className="btn primary big" disabled={busy || code.length !== 6}>{x.sign.verify}</button>
      <button type="button" className="btn" disabled={wait > 0} onClick={resend}>{wait > 0 ? fill(x.sign.resendIn, { n: wait }) : x.sign.resend}</button>
    </form>
  );
}

function EmailForm({ label, submitLabel, onChange }: { label: string; submitLabel: string; onChange: (w: Who) => void }) {
  const t = useT();
  const x = useX();
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { onChange(await api.setEmail(email.trim())); } catch (e2) { setErr(errText(e2, x.sign.errors, t.errors)); }
    setBusy(false);
  };
  return (
    <form className="stack" onSubmit={submit}>
      <label className="field"><span>{label}</span><input type="email" inputMode="email" dir="ltr" autoCapitalize="none" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
      {err && <p className="notice error" role="alert">{err}</p>}
      <button className="btn primary big" disabled={busy}>{submitLabel}</button>
    </form>
  );
}

function Pending({ who, onChange }: { who: Extract<Who, { state: 'unverified' }>; onChange: Props['onChange'] }) {
  const x = useX();
  const [changing, setChanging] = useState(false);
  const signOut = async () => { await api.logout().catch(() => undefined); onChange(await api.who()); };
  const out = <button type="button" className="link center" onClick={signOut}>{x.sign.signOut}</button>;
  if (!who.email) {
    // an account from before e-mail sign-in: ownership was just proven with its username and password
    return <Frame><h1>{x.sign.addTitle}</h1><p className="muted">{x.sign.addHint}</p>{!who.mailAvailable && <p className="notice error">{x.sign.mailDown}</p>}<EmailForm label={x.sign.email} submitLabel={x.sign.sendCode} onChange={onChange} />{out}</Frame>;
  }
  if (changing) {
    return <Frame back={() => setChanging(false)}><h1>{x.sign.changeEmail}</h1><EmailForm label={x.sign.newEmail} submitLabel={x.sign.sendToNew} onChange={(w) => { setChanging(false); onChange(w); }} /></Frame>;
  }
  return (
    <Frame>
      <h1>{x.sign.codeTitle}</h1>
      <p className="muted">{x.sign.codeSentTo} <bdi dir="ltr" className="strong">{who.email}</bdi></p>
      {!who.mailAvailable && <p className="notice error">{x.sign.mailDown}</p>}
      <CodeForm onVerified={onChange} resendIn={who.resendIn} />
      <button type="button" className="link center" onClick={() => setChanging(true)}>{x.sign.changeEmail}</button>
      {out}
    </Frame>
  );
}

export function AuthFlow({ who, invited, onChange }: Props) {
  const [view, setView] = useState<'entry' | 'login' | 'register'>('entry');
  useEffect(() => { window.scrollTo(0, 0); }, [view, who.state]);
  if (who.state === 'unverified') return <Pending who={who} onChange={onChange} />;
  if (view === 'login') return <Login who={who} onChange={onChange} back={() => setView('entry')} toRegister={() => setView('register')} />;
  if (view === 'register') return <Register who={who} onChange={onChange} back={() => setView('entry')} toLogin={() => setView('login')} />;
  return <Entry who={who} invited={invited} go={setView} />;
}
