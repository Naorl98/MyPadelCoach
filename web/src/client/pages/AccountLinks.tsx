import { FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { fill, useT } from '../i18n';
import { errText } from '../me';
import { useX } from '../strings';

/** Password recovery by verified e-mail: request a link, or use one. */
export function Recover() {
  const t = useT();
  const x = useX();
  const [email, setEmail] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.recover(email); setMsg({ ok: true, text: x.auth.recoverSent }); } catch (e2) { setMsg({ ok: false, text: errText(e2, { ...x.auth.errors, mail_unavailable: x.auth.recoverUnavailable }, t.errors) }); }
  };
  return (
    <form className="stack" onSubmit={send}>
      <h1>{x.auth.recoverTitle}</h1>
      {(
        <>
          <p className="muted">{x.auth.recoverHint}</p>
          <label className="field"><span>{x.sign.email}</span><input type="email" dir="ltr" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <button className="btn primary">{x.auth.recoverSend}</button>
        </>
      )}
      {msg && <p className={`notice ${msg.ok ? '' : 'error'}`} role="status">{msg.text}</p>}
    </form>
  );
}

export function ResetPassword({ token }: { token: string }) {
  const t = useT();
  const x = useX();
  const [pw, setPw] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try { await api.resetPassword(token, pw); setMsg({ ok: true, text: x.auth.resetDone }); } catch (e2) { setMsg({ ok: false, text: errText(e2, x.auth.errors, t.errors) }); }
  };
  return (
    <form className="stack" onSubmit={save}>
      <h1>{x.auth.resetTitle}</h1>
      {!msg?.ok && <label className="field"><span>{x.auth.newPassword}</span><input type="password" dir="ltr" required minLength={8} autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /><small className="muted">{x.auth.passwordHint}</small></label>}
      {!msg?.ok && <button className="btn primary">{x.auth.resetDo}</button>}
      {msg && <p className={`notice ${msg.ok ? '' : 'error'}`} role="status">{msg.text}</p>}
      {msg?.ok && <a className="btn primary" href="#/">{x.sign.login}</a>}
    </form>
  );
}

/** An invited partner opens the link: preview, then join. */
export function Join({ token }: { token: string }) {
  const t = useT();
  const x = useX();
  const [inv, setInv] = useState<Awaited<ReturnType<typeof api.invite>> | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.invite(token).then(setInv).catch((e) => setErr(errText(e, x.share.joinErrors, t.errors))); }, [token]);
  const join = async () => {
    setBusy(true);
    try { const r = await api.acceptInvite(token); location.hash = `/v/${r.videoId}`; } catch (e) { setErr(errText(e, x.share.joinErrors, t.errors)); setBusy(false); }
  };
  return (
    <div className="stack">
      <h1>{x.share.joinTitle}</h1>
      {err && <p className="notice error" role="alert">{err}</p>}
      {!inv && !err && <p className="muted">{t.loading}</p>}
      {inv && (inv.own ? <p className="notice">{x.share.joinOwn}</p> : (
        <div className="card stack">
          <p>{inv.ownerName ? fill(x.share.joinBody, { name: inv.ownerName }) : x.share.joinBodyAnon}</p>
          {inv.acceptedVideoId
            ? <a className="btn primary big" href={`#/v/${inv.acceptedVideoId}`}>{x.share.joinOpen}</a>
            : <button className="btn primary big" disabled={busy} onClick={join}>{x.share.joinDo}</button>}
          <p className="muted small">{x.share.copyNote}</p>
        </div>
      ))}
    </div>
  );
}
