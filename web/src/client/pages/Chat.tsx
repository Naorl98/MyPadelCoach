import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { api, ConvInfo, ConvItem, Court, Game, GameIn, Msg } from '../api';
import { useContext } from 'react';
import { fill, I18n, useT } from '../i18n';
import { errText, useMe } from '../me';
import { useX } from '../strings';
import { VenueCard } from './Venues';
import { GAME_LEVELS } from '../../shared/venue';
import { IL_TZ, utcToIsrael } from '../../shared/time';
import { AuthCard } from './Profile';
import { listingName, Price } from './Market';

const go = (hash: string) => { location.hash = hash; };
type X = ReturnType<typeof useX>;
/** A member's name; the account behind it may have been deleted. */
const nameOf = (x: X, u: { name: string | null } | null | undefined) => u?.name ?? x.social.deletedUser;
/** A conversation's title: a direct chat with a deleted account has no name to show. */
const titleOf = (x: X, c: { kind: 'direct' | 'group'; title: string; peer: { name: string | null } | null }) =>
  (c.kind === 'direct' && (c.peer?.name === null || !c.title) ? x.social.deletedUser : c.title);
const names = (text: string) => text.split(/[\s,;]+/).map((s) => s.replace(/^@/, '').trim()).filter(Boolean);

/** Run `fn` now and every `ms` while the page is visible; nothing is requested while it is hidden. */
function useVisiblePoll(fn: () => void, ms: number, on = true) {
  const ref = useRef(fn);
  ref.current = fn;
  useEffect(() => {
    if (!on) return;
    let timer: number | undefined;
    const start = () => { stop(); if (document.visibilityState === 'visible') { ref.current(); timer = window.setInterval(() => ref.current(), ms); } };
    const stop = () => { if (timer !== undefined) { clearInterval(timer); timer = undefined; } };
    start();
    document.addEventListener('visibilitychange', start);
    return () => { stop(); document.removeEventListener('visibilitychange', start); };
  }, [ms, on]);
}

function MembersOnly() {
  const x = useX();
  const { reload } = useMe();
  return <><h1>{x.chat.title}</h1><p className="notice">{x.chat.membersOnly}</p><AuthCard onDone={reload} /></>;
}

function lastLine(x: ReturnType<typeof useX>, c: ConvItem) {
  if (c.state === 'requested') return x.chat.requestFrom;
  if (c.state === 'invited') return fill(x.chat.inviteFrom, { name: c.inviter ?? '' });
  if (!c.last) return c.kind === 'group' && c.members ? fill(x.chat.membersN, { n: c.members }) : '';
  const body = c.last.kind === 'text' ? c.last.body || x.market.chatListing : c.last.kind === 'post' ? x.chat.lastPost : c.last.kind === 'game' ? x.chat.lastGame : x.chat.lastSystem;
  return (c.last.mine && c.last.kind !== 'system' ? x.chat.you : '') + body;
}

function ConvRow({ c }: { c: ConvItem }) {
  const x = useX();
  return (
    <li>
      <a className="convrow" href={`#/chat/${c.id}`}>
        <span className={`avatar sm ${c.kind === 'group' ? 'grp' : ''}`} aria-hidden>{(titleOf(x, c) || '?').slice(0, 1)}</span>
        <span className="grow">
          <b dir="auto">{titleOf(x, c)}</b>
          <span className="muted small clip1" dir="auto">{lastLine(x, c)}</span>
        </span>
        {c.unread > 0 && <span className="count" aria-label={fill(x.unread, { n: c.unread })}>{c.unread > 99 ? '99+' : c.unread}</span>}
      </a>
    </li>
  );
}

export function ChatHome({ onSeen }: { onSeen: () => void }) {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  const [list, setList] = useState<ConvItem[] | null>(null);
  const load = useCallback(() => { api.chats().then((r) => { setList(r.conversations); onSeen(); }).catch(() => undefined); }, [onSeen]);
  useVisiblePoll(load, 30_000, !!me?.registered);
  if (!me) return <p className="muted">{t.loading}</p>;
  if (!me.registered) return <MembersOnly />;
  const pending = list?.filter((c) => c.state !== 'active') ?? [];
  const active = list?.filter((c) => c.state === 'active' && !c.venue) ?? [];
  const communities = list?.filter((c) => c.state === 'active' && c.venue) ?? [];
  return (
    <>
      <div className="row between"><h1>{x.chat.title}</h1><a className="btn primary" href="#/chat/new">{x.chat.newChat}</a></div>
      {!list && <p className="muted">{t.loading}</p>}
      {pending.length > 0 && <section className="stack tight"><h2>{x.chat.requests}</h2><ul className="convlist">{pending.map((c) => <ConvRow key={c.id} c={c} />)}</ul></section>}
      <section className="stack tight" aria-labelledby="venues-h">
        <div className="row between"><h2 id="venues-h">{x.venue.title}</h2><a className="btn small" href="#/chat/venues">{x.venue.directory}</a></div>
        {communities.length > 0
          ? <ul className="convlist">{communities.map((c) => <ConvRow key={c.id} c={c} />)}</ul>
          : <a className="card venuecta" href="#/chat/venues">{x.venue.lede}</a>}
      </section>
      {list && !list.length && <p className="notice">{x.chat.empty}</p>}
      {active.length > 0 && <ul className="convlist">{active.map((c) => <ConvRow key={c.id} c={c} />)}</ul>}
    </>
  );
}

export function NewChat({ to }: { to?: string }) {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  const [mode, setMode] = useState<'direct' | 'group'>('direct');
  const [username, setUsername] = useState(to ?? '');
  const [body, setBody] = useState('');
  const [title, setTitle] = useState('');
  const [invite, setInvite] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  if (!me) return <p className="muted">{t.loading}</p>;
  if (!me.registered) return <MembersOnly />;
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try {
      if (mode === 'direct') go(`/chat/${(await api.chatDirect(names(username)[0] ?? '', body.trim() || undefined)).id}`);
      else {
        const r = await api.chatGroup(title.trim(), names(invite));
        if (r.skipped.length) sessionStorage.setItem(`skipped:${r.id}`, r.skipped.join(', '));
        go(`/chat/${r.id}`);
      }
    } catch (e2) { setErr(errText(e2, x.chat.errors, t.errors)); setBusy(false); }
  };
  return (
    <>
      <h1>{x.chat.newChat}</h1>
      <div className="segs fit" role="tablist">
        {(['direct', 'group'] as const).map((k) => <button key={k} role="tab" aria-selected={mode === k} className={`seg ${mode === k ? 'on' : ''}`} onClick={() => setMode(k)}>{x.chat[k]}</button>)}
      </div>
      <form className="card stack" onSubmit={submit}>
        {mode === 'direct' ? (
          <>
            <label className="field"><span>{x.chat.username}</span><input dir="ltr" autoCapitalize="none" autoCorrect="off" required minLength={3} maxLength={25} value={username} onChange={(e) => setUsername(e.target.value)} /><small className="muted">{x.chat.usernameHint}</small></label>
            <label className="field"><span>{x.chat.firstMessage}</span><textarea dir="auto" rows={3} maxLength={2000} required value={body} onChange={(e) => setBody(e.target.value)} /></label>
            <p className="muted small">{x.chat.firstNote}</p>
          </>
        ) : (
          <>
            <label className="field"><span>{x.chat.groupName}</span><input dir="auto" required maxLength={60} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
            <label className="field"><span>{x.chat.groupMembers}</span><textarea dir="ltr" autoCapitalize="none" rows={2} value={invite} onChange={(e) => setInvite(e.target.value)} /><small className="muted">{x.chat.groupMembersHint}</small></label>
          </>
        )}
        {err && <p className="notice error" role="alert">{err}</p>}
        <button className="btn primary big" disabled={busy}>{mode === 'direct' ? x.chat.startDirect : x.chat.createGroup}</button>
      </form>
    </>
  );
}

/** Choose a conversation to send a feed post into. */
export function SharePick({ postId }: { postId: string }) {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  const [list, setList] = useState<ConvItem[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { if (me?.registered) api.chats().then((r) => setList(r.conversations.filter((c) => c.state === 'active'))).catch(() => setList([])); }, [me?.registered]);
  if (!me) return <p className="muted">{t.loading}</p>;
  if (!me.registered) return <MembersOnly />;
  const send = async (id: string) => {
    try { await api.chatSend(id, { postId }); go(`/chat/${id}`); } catch (e) { setErr(errText(e, x.chat.errors, t.errors)); }
  };
  return (
    <>
      <h1>{x.chat.shareTitle}</h1>
      <p className="muted">{x.chat.shareHint}</p>
      {err && <p className="notice error" role="alert">{err}</p>}
      {!list && <p className="muted">{t.loading}</p>}
      {list && !list.length && <><p className="notice">{x.chat.shareNone}</p><a className="btn primary" href="#/chat/new">{x.chat.newChat}</a></>}
      <ul className="convlist">
        {list?.map((c) => (
          <li key={c.id}><button className="convrow" onClick={() => send(c.id)}>
            <span className={`avatar sm ${c.kind === 'group' ? 'grp' : ''}`} aria-hidden>{(titleOf(x, c) || '?').slice(0, 1)}</span>
            <span className="grow"><b dir="auto">{titleOf(x, c)}</b></span><span className="btn small">{x.chat.send}</span>
          </button></li>
        ))}
      </ul>
    </>
  );
}

// ---- game card -------------------------------------------------------------------------------------------
function GameForm({ game, venue, onSubmit, onCancel }: { game?: Game; venue?: { id: string; name: string } | null; onSubmit: (g: GameIn) => Promise<void>; onCancel: () => void }) {
  const t = useT();
  const x = useX();
  const [courts, setCourts] = useState<Court[]>([]);
  const [courtId, setCourtId] = useState(game?.court.id ?? '');
  const [startsAt, setStartsAt] = useState(game ? utcToIsrael(game.startsAt) : '');
  const [capacity, setCapacity] = useState(game?.capacity ?? 4);
  const [note, setNote] = useState(game?.note ?? '');
  const [courtNo, setCourtNo] = useState(game?.courtNo ?? '');
  const [level, setLevel] = useState(game?.level ?? '');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (venue) return; api.courts('').then((r) => setCourts(r.courts.filter((c) => c.status !== 'suggested'))).catch(() => undefined); }, []);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr('');
    try { await onSubmit({ ...(venue ? {} : { courtId }), startsAt, capacity, note: note.trim(), courtNo: courtNo.trim() || null, level: level || null }); } catch (e2) { setErr(errText(e2, x.game.errors, t.errors)); setBusy(false); }
  };
  return (
    <form className="card stack gameform" onSubmit={submit}>
      <b>{venue ? x.venue.propose : x.game.title}</b>
      <p className="muted small">{venue ? x.venue.proposeHint : x.game.purpose}</p>
      {venue ? <p className="notice" dir="auto">{fill(x.venue.venueFixed, { name: venue.name })}</p> : <label className="field"><span>{x.game.court}</span>
        <select required value={courtId} onChange={(e) => setCourtId(e.target.value)}><option value="" disabled>{x.game.court}</option>{courts.map((c) => <option key={c.id} value={c.id}>{c.name}{c.city ? `, ${c.city}` : ''}</option>)}</select>
      </label>}
      <label className="field"><span>{x.game.when} <small className="pill">{x.game.israelTime}</small></span>
        <input type="datetime-local" required value={startsAt} min={utcToIsrael(Date.now())} onChange={(e) => setStartsAt(e.target.value.slice(0, 16))} />
      </label>
      <label className="field"><span>{x.game.players}</span>
        <select value={capacity} onChange={(e) => setCapacity(Number(e.target.value))}>{[2, 3, 4, 5, 6, 8, 10, 12].map((n) => <option key={n} value={n}>{n}</option>)}</select>
      </label>
      <label className="field"><span>{x.venue.courtNo} <small className="muted">{x.game.optional}</small></span><input dir="auto" maxLength={12} value={courtNo} onChange={(e) => setCourtNo(e.target.value)} /></label>
      <label className="field"><span>{x.venue.level} <small className="muted">{x.game.optional}</small></span>
        <select value={level} onChange={(e) => setLevel(e.target.value)}><option value="">-</option>{[...new Set([...GAME_LEVELS, ...(level ? [level] : [])])].map((l) => <option key={l} value={l}>{l}</option>)}</select>
      </label>
      <label className="field"><span>{x.game.note} <small className="muted">{x.game.optional}</small></span><input dir="auto" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      {err && <p className="notice error" role="alert">{err}</p>}
      <div className="row"><button className="btn primary" disabled={busy}>{game ? x.game.save : x.game.publish}</button><button type="button" className="btn" onClick={onCancel}>{t.cancel}</button></div>
    </form>
  );
}

function GameCard({ game, venue, onChange }: { game: Game; venue?: { id: string; name: string } | null; onChange: (g: Game) => void }) {
  const t = useT();
  const x = useX();
  const { locale } = useContext(I18n);
  const [err, setErr] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const when = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'he-IL', { timeZone: IL_TZ, weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(game.startsAt));
  const past = game.state ? game.state === 'expired' : game.startsAt < Date.now();
  const cancelled = game.status === 'cancelled';
  const state = cancelled ? x.game.cancelled : past ? (venue ? x.venue.expired : x.game.past) : game.left === 0 ? x.game.full : game.left === 1 ? x.game.left1 : fill(x.game.left, { n: game.left });
  const act = async (a: 'join' | 'leave' | 'cancel') => {
    if (a === 'cancel' && !confirm(x.game.cancelConfirm)) return;
    setBusy(true); setErr('');
    try { onChange((await api.gameAct(game.id, a)).game); } catch (e) { setErr(errText(e, x.game.errors, t.errors)); }
    setBusy(false);
  };
  if (editing) return <GameForm game={game} venue={venue} onCancel={() => setEditing(false)} onSubmit={async (g) => { onChange((await api.gameEdit(game.id, g)).game); setEditing(false); }} />;
  return (
    <article className={`gamecard ${cancelled ? 'off' : ''}`} aria-label={x.game.title}>
      <header><b>{venue ? x.venue.propose : x.game.title}</b><span className={`pill ${cancelled ? 'bad' : game.left === 0 ? 'warn' : 'good'}`} role="status">{state}</span></header>
      <p className="gwhen">{when} <small className="muted">{x.game.israelTime}</small></p>
      <p dir="auto"><b>{game.court.name}</b>{game.court.city ? `, ${game.court.city}` : ''}</p>
      {(game.courtNo || game.level) && <p className="small" dir="auto">{[game.courtNo ? fill(x.venue.courtNoShort, { n: game.courtNo }) : '', game.level ? fill(x.venue.levelShort, { level: game.level }) : ''].filter(Boolean).join(' · ')}</p>}
      {game.note && <p dir="auto">{game.note}</p>}
      <p className="muted small">{fill(x.game.coming, { n: game.players.length, cap: game.capacity })}: <span dir="auto">{game.players.map((p) => nameOf(x, p)).join(', ')}</span></p>
      <p className="muted small">{fill(x.game.organizer, { name: nameOf(x, game.organizer) })}</p>
      {err && <p className="notice error" role="alert">{err}</p>}
      {!cancelled && !past && (
        <div className="row">
          {game.joined
            ? <button className="btn small" disabled={busy} onClick={() => act('leave')}>{x.game.leave}</button>
            : <button className="btn primary small" disabled={busy || game.left === 0} onClick={() => act('join')}>{x.game.join}</button>}
          {game.isOrganizer && <><button className="btn small" onClick={() => setEditing(true)}>{x.game.edit}</button><button className="btn small danger" disabled={busy} onClick={() => act('cancel')}>{x.game.cancel}</button></>}
        </div>
      )}
      <p className="muted small">{venue ? x.venue.proposeHint : x.game.purpose}</p>
    </article>
  );
}

// ---- one conversation ---------------------------------------------------------------------------------
function InfoPanel({ info, reload, onLeft }: { info: ConvInfo; reload: () => void; onLeft: () => void }) {
  const t = useT();
  const x = useX();
  const [invite, setInvite] = useState('');
  const [note, setNote] = useState('');
  const run = async (f: () => Promise<unknown>, done?: string) => { setNote(''); try { await f(); if (done) setNote(done); reload(); } catch (e) { setNote(errText(e, x.chat.errors, t.errors)); } };
  const owner = info.role === 'owner';
  const peerName = info.peer?.username ?? null;
  return (
    <section className="card stack" aria-label={x.chat.info}>
      {info.kind === 'direct' && info.peer && !peerName && <p className="muted">{x.social.deletedUser}</p>}
      {info.kind === 'direct' && info.peer && peerName && (
        <>
          <div className="row"><a className="btn small" href={`#/u/${encodeURIComponent(peerName)}`}>{x.chat.profile}</a>
            <button className="btn small" onClick={() => run(() => api.block(peerName, !info.peer!.blocked))}>{info.peer.blocked ? x.chat.unblock : x.chat.block}</button>
            <button className="btn small danger" onClick={() => run(() => api.report('user', peerName, 'abuse'), x.chat.reported)}>{x.chat.reportUser}</button></div>
          <p className="muted small">{x.chat.blockNote}</p>
        </>
      )}
      {info.kind === 'group' && (
        <>
          <b>{x.chat.members}</b>
          <ul className="clist">
            {info.members.map((u, i) => (
              <li key={u.username ?? `deleted-${i}`} className="row between">
                {u.username ? <a href={`#/u/${encodeURIComponent(u.username)}`} dir="auto">{nameOf(x, u)}</a> : <span className="muted">{x.social.deletedUser}</span>}
                <span className="row">
                  {u.role === 'owner' && <span className="pill">{x.chat.owner}</span>}
                  {u.state === 'invited' && <span className="pill warn">{x.chat.invitedTag}</span>}
                  {owner && !u.me && u.username && <button className="btn small danger" onClick={() => run(() => api.chatRemove(info.id, u.username!))}>{x.chat.remove}</button>}
                </span>
              </li>
            ))}
          </ul>
          {owner && (
            <form className="stack tight" onSubmit={async (e) => { e.preventDefault(); try { const r = await api.chatInvite(info.id, names(invite)); setInvite(''); setNote(r.skipped.length ? fill(x.chat.skipped, { names: r.skipped.join(', ') }) : ''); reload(); } catch (e2) { setNote(errText(e2, x.chat.errors, t.errors)); } }}>
              <label className="field"><span>{x.chat.invite}</span><input dir="ltr" autoCapitalize="none" required value={invite} onChange={(e) => setInvite(e.target.value)} /><small className="muted">{x.chat.groupMembersHint}</small></label>
              <div className="row"><button className="btn small primary">{x.chat.invite}</button>
                <button type="button" className="btn small" onClick={() => { const v = prompt(x.chat.groupName, info.title); if (v?.trim()) run(() => api.chatRename(info.id, v.trim())); }}>{x.chat.rename}</button></div>
            </form>
          )}
          <button className="btn small danger start" onClick={() => { if (confirm(x.chat.leaveConfirm)) api.chatLeave(info.id).then(onLeft).catch((e) => setNote(errText(e, x.chat.errors, t.errors))); }}>{x.chat.leave}</button>
        </>
      )}
      {note && <p className="notice" role="status">{note}</p>}
    </section>
  );
}

export function Conversation({ id, onSeen }: { id: string; onSeen: () => void }) {
  const t = useT();
  const x = useX();
  const { me } = useMe();
  const [info, setInfo] = useState<ConvInfo | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [games, setGames] = useState<Record<string, Game>>({});
  const [more, setMore] = useState(false);
  const [peerState, setPeerState] = useState<string | null>(null);
  const [gone, setGone] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const [panel, setPanel] = useState<'none' | 'info' | 'game'>('none');
  const [reportedId, setReportedId] = useState<number | null>(null);
  const cursor = useRef({ last: 0, gsince: 0, loaded: false, busy: false });
  const endRef = useRef<HTMLDivElement>(null);
  const skipped = useRef(sessionStorage.getItem(`skipped:${id}`));
  useEffect(() => sessionStorage.removeItem(`skipped:${id}`), [id]);

  const merge = useCallback((list: Game[]) => { if (list.length) setGames((g) => ({ ...g, ...Object.fromEntries(list.map((k) => [k.id, k])) })); }, []);
  const loadInfo = useCallback(() => api.chat(id).then(setInfo).catch(() => setGone(true)), [id]);
  useEffect(() => { if (me?.registered) loadInfo(); }, [me?.registered, loadInfo]);

  const canRead = !!info && (info.state === 'active' || (info.state === 'requested' && info.kind === 'direct'));
  const poll = useCallback(async () => {
    const c = cursor.current;
    if (c.busy) return;
    c.busy = true;
    try {
      const first = !c.loaded;
      const r = await api.chatMessages(id, first ? '' : `?after=${c.last}&gsince=${c.gsince}`);
      c.loaded = true; c.gsince = r.now;
      setPeerState(r.peerState);
      merge(r.games);
      if (first) setMore(r.more);
      if (r.messages.length) {
        c.last = r.messages[r.messages.length - 1].id;
        setMsgs((old) => [...old, ...r.messages.filter((m) => !old.some((o) => o.id === m.id))]);
        if (r.state === 'active') api.chatRead(id, c.last).then(onSeen).catch(() => undefined);
        requestAnimationFrame(() => endRef.current?.scrollIntoView({ block: 'end' }));
      }
    } catch (e) { if ((e as { status?: number }).status === 404) setGone(true); }
    c.busy = false;
  }, [id, merge, onSeen]);
  // messages are requested only while this conversation is open and the page is visible
  useVisiblePoll(poll, 4000, canRead && !gone);

  const older = async () => {
    const r = await api.chatMessages(id, `?before=${msgs[0].id}`);
    merge(r.games); setMore(r.more); setMsgs((old) => [...r.messages, ...old]);
  };
  const send = async (e: FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setErr(''); setText('');
    try { await api.chatSend(id, { body }); await poll(); } catch (e2) { setText(body); setErr(errText(e2, x.chat.errors, t.errors)); }
  };
  const answer = async (accept: boolean) => {
    try { await api.chatAnswer(id, accept); onSeen(); if (accept) { cursor.current = { last: 0, gsince: 0, loaded: false, busy: false }; setMsgs([]); await loadInfo(); } else go('/chat'); } catch (e) { setErr(errText(e, x.chat.errors, t.errors)); }
  };

  if (!me) return <p className="muted">{t.loading}</p>;
  if (!me.registered) return <MembersOnly />;
  if (gone) return <p className="notice error">{x.chat.errors.not_found}</p>;
  if (!info) return <p className="muted">{t.loading}</p>;
  const active = info.state === 'active';
  const blockedWrite = info.kind === 'direct' && (info.peer?.blocked ? x.chat.blockedByMe : peerState === 'declined' ? x.chat.declined : '');
  return (
    <div className="chat">
      <header className="chathead">
        <span className={`avatar sm ${info.kind === 'group' ? 'grp' : ''}`} aria-hidden>{(titleOf(x, info) || '?').slice(0, 1)}</span>
        <div className="grow"><h1 dir="auto">{titleOf(x, info)}</h1>{info.kind === 'group' && <p className="muted small">{fill(x.chat.membersN, { n: info.membersCount })}</p>}</div>
        {active && <button className="btn small" aria-expanded={panel === 'info'} onClick={() => setPanel(panel === 'info' ? 'none' : 'info')}>{x.chat.info}</button>}
      </header>
      {skipped.current && <p className="notice">{fill(x.chat.skipped, { names: skipped.current })}</p>}
      {info.venue && active && <VenueCard venue={info.venue} muted={!!info.muted} onChanged={loadInfo} onLeft={() => { onSeen(); go('/chat/venues'); }} onPropose={blockedWrite ? undefined : () => setPanel('game')} />}
      {panel === 'info' && <InfoPanel info={info} reload={loadInfo} onLeft={() => go('/chat')} />}
      {info.state === 'invited' && (
        <div className="card stack"><p>{fill(x.chat.inviteBanner, { name: info.inviter ?? '', title: info.title, n: info.membersCount })}</p>
          <div className="row"><button className="btn primary" onClick={() => answer(true)}>{x.chat.join}</button><button className="btn" onClick={() => answer(false)}>{x.chat.decline}</button></div></div>
      )}
      {more && <button className="link center" onClick={older}>{x.chat.older}</button>}
      <ol className="msgs" aria-live="polite">
        {msgs.map((m) => {
          if (m.kind === 'system') return <li key={m.id} className="sys">{fill(x.chat.system[m.body] ?? '', { name: nameOf(x, m.author) })}</li>;
          const game = m.kind === 'game' && m.gameId ? games[m.gameId] : null;
          return (
            <li key={m.id} className={`msg ${m.mine ? 'mine' : ''} ${m.kind !== 'text' || m.listing ? 'wide' : ''}`}>
              {!m.mine && info.kind === 'group' && <span className="who" dir="auto">{nameOf(x, m.author)}</span>}
              {m.hidden ? <p className="muted">{x.chat.hidden}</p> : (
                <>
                  {m.kind === 'post' && (m.post?.unavailable || !m.post
                    ? <p className="muted">{x.chat.postGone}</p>
                    : <a className="sharedpost" href={`#/p/${m.post.id}`}>{m.post.posterUrl && <img src={m.post.posterUrl} alt="" loading="lazy" />}<span><b>{x.chat.openPost}</b><small className="muted" dir="auto">{fill(x.chat.by, { name: m.post.author || x.social.deletedUser })}{m.post.caption ? `: ${m.post.caption}` : ''}</small></span></a>)}
                  {m.listing && (m.listing.unavailable
                    ? <p className="muted">{x.market.chatUnavailable}</p>
                    : (
                      <a className="sharedpost listingcard" href={`#/market/${m.listing.id}`} aria-label={`${x.market.chatOpen}: ${listingName(x, m.listing)}`}>
                        {m.listing.photoUrl && <img src={m.listing.photoUrl} alt="" loading="lazy" />}
                        <span><b dir="auto">{listingName(x, m.listing)}</b><Price value={m.listing.priceIls} />{m.listing.status === 'sold' && <small className="pill quiet">{x.market.sold}</small>}</span>
                      </a>
                    ))}
                  {game && <GameCard game={game} venue={info.venue} onChange={(g) => merge([g])} />}
                  {m.body && <p dir="auto">{m.body}</p>}
                </>
              )}
              <span className="meta"><time dir="ltr">{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
                {!m.mine && !m.hidden && (reportedId === m.id ? <span>{x.chat.reported}</span> : <button className="link" onClick={() => api.report('message', String(m.id), 'abuse').then(() => setReportedId(m.id)).catch(() => undefined)}>{x.chat.report}</button>)}</span>
            </li>
          );
        })}
      </ol>
      <div ref={endRef} />
      {info.state === 'requested' && (
        <div className="card stack"><p>{fill(x.chat.requestBanner, { name: titleOf(x, info) })}</p>
          <div className="row"><button className="btn primary" onClick={() => answer(true)}>{x.chat.accept}</button><button className="btn" onClick={() => answer(false)}>{x.chat.decline}</button>
            {info.peer?.username && <button className="btn danger" onClick={() => api.block(info.peer!.username!, true).then(() => { onSeen(); go('/chat'); })}>{x.chat.block}</button>}</div></div>
      )}
      {active && peerState === 'requested' && <p className="muted small center">{x.chat.pending}</p>}
      {panel === 'game' && <GameForm venue={info.venue} onCancel={() => setPanel('none')} onSubmit={async (g) => { merge([(await api.gameCreate(id, g)).game]); setPanel('none'); await poll(); }} />}
      {err && <p className="notice error" role="alert">{err}</p>}
      {active && (info.venue?.closed ? <p className="notice">{x.venue.closedNote}</p> : blockedWrite ? <p className="notice">{blockedWrite}</p> : (
        <form className="composer chatbox" onSubmit={send}>
          {panel !== 'game' && !info.venue && <button type="button" className="btn small gamebtn" onPointerDown={(e) => e.preventDefault()} onClick={() => { (document.activeElement as HTMLElement | null)?.blur(); setPanel('game'); }}>{info.venue ? x.venue.propose : x.game.create}</button>}
          <div className="row nowrap">
            <textarea dir="auto" rows={1} maxLength={2000} enterKeyHint="send" aria-label={x.chat.write} placeholder={x.chat.write} value={text} onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
            <button className="btn primary" disabled={!text.trim()} onPointerDown={(e) => e.preventDefault()}>{x.chat.send}</button>
          </div>
        </form>
      ))}
    </div>
  );
}
