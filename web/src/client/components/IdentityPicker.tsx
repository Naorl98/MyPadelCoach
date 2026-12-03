import { navigate } from '../App';
import { useEffect, useMemo, useState } from 'react';
import type { Identity, Role } from '../../shared/coach/types';
import { api, Selection, SelectionTrack } from '../api';
import { clock, fill, useT } from '../i18n';

import { Assign, autoTeam, together } from '../teamFill';
import { identityFromSlots, partnerOf } from '../../shared/coach/players';

/** Is this track somebody of the filmed court? People on other courts are never offered as players. */
export const isCandidate = (x: SelectionTrack) => (x.member === undefined ? x.on_court_frac >= 0.5 : x.member === true);

/** Box of a track at time t (nearest sample within 1.5 s), from the ~1 Hz selection path. */
export function boxAt(tr: SelectionTrack, t: number): number[] | null {
  let best: number[] | null = null, bd = 1.5;
  for (const p of tr.path) {
    const d = Math.abs(p[0] - t);
    if (d <= bd) { bd = d; best = p.slice(1); }
  }
  return best;
}


/** Fill in opponents automatically: on-court tracks on the other side of the net from "me". */
function autoOpponents(tracks: SelectionTrack[], a: Assign): Assign {
  const out: Assign = { ...a };
  const meId = Number(Object.keys(a).find((k) => a[Number(k)] === 'me'));
  const me = tracks.find((x) => x.id === meId);
  if (!me?.side) return out;
  const opp: Record<'opp1' | 'opp2', SelectionTrack[]> = { opp1: [], opp2: [] };
  for (const tr of tracks.filter((x) => x.side && x.side !== me.side && isCandidate(x) && x.end - x.start >= 2 && !(x.id in a)).sort((x, y) => y.n - x.n)) {
    const slot = !opp.opp1.some((o) => together(o, tr)) ? 'opp1' : !opp.opp2.some((o) => together(o, tr)) ? 'opp2' : null;
    if (slot) { opp[slot].push(tr); out[tr.id] = slot; }
  }
  return out;
}

export function IdentityPicker({ videoId, initial, onDone, onCancel }: { videoId: string; initial: Identity | null; onDone: () => void; onCancel?: () => void }) {
  const t = useT();
  const [sel, setSel] = useState<Selection | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [frame, setFrame] = useState(0);
  const [assign, setAssign] = useState<Assign>(() => {
    const a: Assign = {};
    if (initial) for (const r of ['me', 'partner', 'opp1', 'opp2'] as Role[]) for (const id of initial[r] ?? []) a[id] = r;
    return a;
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  // two taps on the players the analysis found; the fragment list is a recovery tool behind a link
  const [manual, setManual] = useState(false);
  const [meSlot, setMeSlot] = useState<string | null>(null);
  const [partnerSlot, setPartnerSlot] = useState<string | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const s = await api.selection(videoId);
        const names = [...s.keyframes.map((k) => k.file), ...s.tracks.map((x) => x.thumb?.file).filter(Boolean) as string[]];
        const u: Record<string, string> = {};
        for (let i = 0; i < names.length; i += 150) Object.assign(u, (await api.mediaUrls(videoId, names.slice(i, i + 150))).urls);
        setUrls(u);
        setSel(s);
        // start on the keyframe where the most candidate players are visible
        const cands = s.tracks.filter(isCandidate);
        let best = 0, bn = -1;
        s.keyframes.forEach((k, i) => {
          // players in view, then closeness to the moment the analysis found clearest
          const n = (s.players?.length ? s.players.filter((p) => p.tracks.some((id) => { const tr = s.tracks.find((x) => x.id === id); return !!tr && !!boxAt(tr, k.t); })).length : cands.filter((x) => boxAt(x, k.t)).length)
            - (s.picker_t != null ? Math.min(0.9, Math.abs(k.t - s.picker_t) / 100) : 0);
          if (n > bn) { bn = n; best = i; }
        });
        setFrame(best);
        if (initial?.me?.length && s.players?.length) {
          const slotOf = (ids: number[]) => s.players!.find((p) => p.tracks.some((id) => ids.includes(id)))?.slot ?? null;
          setMeSlot(slotOf(initial.me)); setPartnerSlot(initial.partner?.length ? slotOf(initial.partner) : null);
        }
      } catch { setErr(t.errors.generic); }
    })();
  }, [videoId]);

  // candidates: tracked for at least 2 s; people who never enter the court are listed last
  const tracks = useMemo(() => (sel?.tracks ?? []).filter((x) => x.end - x.start >= 2 && x.member !== false && (x.member !== undefined || x.on_court_frac >= 0.5)).sort((a, b) => b.on_court_frac - a.on_court_frac || a.start - b.start), [sel]);
  if (!sel) return err ? <p className="notice error">{err}</p> : <p className="muted">{t.loading}</p>;
  const kf = sel.keyframes[frame];
  // nothing to choose from: say why and what to do, instead of an empty picker
  if (!tracks.length) return (
    <div className="card stack" role="alert">
      <h2>{t.noPlayersTitle}</h2>
      {sel.keyframes[0] && <div className="frame" style={{ aspectRatio: `${sel.video.width} / ${sel.video.height}` }}><img src={urls[sel.keyframes[0].file]} alt="" /></div>}
      <p>{t.noPlayersBody}</p>
      <p className="muted small">{t.noPlayersTips}</p>
      <div className="row">
        <button className="btn" onClick={() => navigate('/new')}>{t.noPlayersCta}</button>
        {onCancel && <button className="btn ghost" onClick={onCancel}>{t.cancel}</button>}
      </div>
    </div>
  );
  const players = sel.players ?? [];
  if (players.length && !manual) {
    const W = sel.video.width, H = sel.video.height;
    const roleOf = (slot: string) => (slot === meSlot ? 'me' : slot === partnerSlot ? 'partner' : meSlot && players.find((p) => p.slot === slot)?.side !== players.find((p) => p.slot === meSlot)?.side ? 'opp1' : null);
    const tapSlot = (slot: string) => {
      const p = players.find((x) => x.slot === slot)!, mine = players.find((x) => x.slot === meSlot);
      if (!mine || slot === meSlot || p.side !== mine.side) {
        // first choice, a change of mind, or "I am on the other side": this is me, and my side-mate is the partner
        if (slot === meSlot) { setMeSlot(null); setPartnerSlot(null); return; }
        setMeSlot(slot); setPartnerSlot(partnerOf(players, slot));
      } else if (slot === partnerSlot) { setMeSlot(slot); setPartnerSlot(meSlot); } // "that one is me": the two swap
      else setPartnerSlot(slot);
    };
    const saveSlots = async () => {
      if (!meSlot) return setErr(t.identityNeedMe);
      setSaving(true);
      try { await api.setIdentity(videoId, identityFromSlots(players, meSlot, partnerSlot)); onDone(); } catch { setErr(t.errors.generic); setSaving(false); }
    };
    const boxOf = (slot: string) => {
      for (const id of players.find((p) => p.slot === slot)!.tracks) { const tr = sel.tracks.find((x) => x.id === id); const b = tr && kf ? boxAt(tr, kf.t) : null; if (b) return b; }
      return null;
    };
    const thumbOf = (slot: string) => players.find((p) => p.slot === slot)!.tracks.map((id) => sel.tracks.find((x) => x.id === id)?.thumb?.file).find((f) => f && urls[f]);
    return (
      <div className="stack">
        <div className="card stack">
          <h2>{t.identityTitle}</h2>
          <p className="prompt">{!meSlot ? t.pickMe : !partnerSlot ? t.pickPartner : t.pickCheck}</p>
          <div className="frame" style={{ aspectRatio: `${W} / ${H}` }}>
            {kf && <img src={urls[kf.file]} alt="" draggable={false} />}
            <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
              {players.map((p) => {
                const b = boxOf(p.slot);
                if (!b) return null;
                const r = roleOf(p.slot);
                const pad = Math.max(0, (W * 0.05 - (b[2] - b[0])) / 2);
                return (
                  <g key={p.slot} className={`tbox r-${r ?? 'unset'}`} onClick={() => tapSlot(p.slot)} data-slot={p.slot}>
                    <rect x={b[0] - pad} y={b[1] - pad} width={b[2] - b[0] + 2 * pad} height={b[3] - b[1] + 2 * pad} className="hit" />
                    <rect x={b[0]} y={b[1]} width={b[2] - b[0]} height={b[3] - b[1]} rx={W * 0.004} vectorEffect="non-scaling-stroke" />
                    {r && <text x={(b[0] + b[2]) / 2} y={Math.max(b[1] - H * 0.012, H * 0.035)} fontSize={H * 0.034} textAnchor="middle">{r === 'opp1' ? t.roles.opp1 : t.roles[r]}</text>}
                  </g>
                );
              })}
            </svg>
          </div>
          <div className="row">
            <button className="btn small" disabled={frame <= 0} onClick={() => setFrame((f) => f - 1)}>{t.prevFrame}</button>
            <input className="grow" type="range" min={0} max={sel.keyframes.length - 1} value={frame} onChange={(e) => setFrame(Number(e.target.value))} aria-label={t.frame} />
            <button className="btn small" disabled={frame >= sel.keyframes.length - 1} onClick={() => setFrame((f) => f + 1)}>{t.nextFrame}</button>
            <span className="muted small" dir="ltr">{kf ? clock(kf.t) : ''}</span>
          </div>
          <ul className="people players">
            {players.map((p, i) => {
              const r = roleOf(p.slot), th = thumbOf(p.slot);
              return (
                <li key={p.slot} className={`r-${r ?? 'unset'}`}>
                  <button className="thumb" onClick={() => tapSlot(p.slot)} aria-label={fill(t.person, { n: i + 1 })} data-slot={p.slot}>{th ? <img src={urls[th]} alt="" /> : <span />}</button>
                  <div className="grow">
                    <div>{r ? (r === 'opp1' ? t.roles.opp1 : t.roles[r]) : fill(t.person, { n: i + 1 })}</div>
                    <div className="muted small">{p.side === 'near' ? t.sideNear : t.sideFar}</div>
                  </div>
                </li>
              );
            })}
          </ul>
          {players.length < 4 && <p className="muted small">{fill(t.playersFound, { n: players.length })}</p>}
          {err && <p className="notice error" role="alert">{err}</p>}
          <button className="btn primary big" disabled={!meSlot || saving} onClick={saveSlots}>{partnerSlot || !meSlot ? t.confirmIdentity : t.noPartner}</button>
          {onCancel && <button className="btn" onClick={onCancel}>{t.cancel}</button>}
          <button className="btn ghost small" onClick={() => setManual(true)}>{t.fixFragments}</button>
        </div>
      </div>
    );
  }
  const hasMe = Object.values(assign).includes('me');
  const hasPartner = Object.values(assign).includes('partner');

  const tap = (id: number) => {
    setAssign((a) => {
      const cur = a[id];
      let next: Assign = { ...a };
      // un-choosing "me" clears every fragment of that player, so the next tap really chooses a new "me"
      if (cur === 'me') { for (const k of Object.keys(next)) if (next[Number(k)] === 'me') delete next[Number(k)]; return next; }
      const hasMeNow = Object.values(a).includes('me');
      if (cur === 'partner' && hasMeNow) { delete next[id]; return next; }
      if (hasMeNow) { next[id] = 'partner'; return autoTeam(sel.tracks, next); }
      // "I am the one marked as partner": that player (all fragments) becomes "me"; opponents stay as they are
      if (cur === 'partner') { for (const k of Object.keys(next)) if (next[Number(k)] === 'partner') next[Number(k)] = 'me'; return next; }
      // choosing someone who had another role (an opponent, the partner) as "me" switches the player:
      // the roles chosen around the previous player no longer hold
      if (cur && cur !== 'none') next = {};
      next[id] = 'me';
      return autoOpponents(sel.tracks, next);
    });
  };
  const setRole = (id: number, r: Role | 'none') => setAssign((a) => ({ ...a, [id]: r }));

  const save = async () => {
    const idn: Identity = { me: [], partner: [], opp1: [], opp2: [] };
    for (const [id, r] of Object.entries(assign)) if (r !== 'none') idn[r].push(Number(id));
    if (!idn.me.length) return setErr(t.identityNeedMe);
    setSaving(true);
    try { await api.setIdentity(videoId, idn); onDone(); } catch { setErr(t.errors.generic); setSaving(false); }
  };

  const W = sel.video.width, H = sel.video.height;
  return (
    <div className="stack">
      <div className="card stack">
        <h2>{t.identityTitle}</h2>
        <p className="muted">{t.identityHint}</p>
        <div className="row">
          <p className="prompt grow">{!hasMe ? t.pickMe : !hasPartner ? t.pickPartner : '✓'}</p>
          {Object.values(assign).some((r) => r !== 'none') && <button className="btn small" onClick={() => setAssign({})}>{t.resetIdentity}</button>}
        </div>
        <div className="frame" style={{ aspectRatio: `${W} / ${H}` }}>
          {kf && <img src={urls[kf.file]} alt="" draggable={false} />}
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
            {kf && tracks.map((tr) => {
              const b = boxAt(tr, kf.t);
              if (!b) return null;
              const r = assign[tr.id];
              // generous tap target for the small far-side players
              const pad = Math.max(0, (W * 0.05 - (b[2] - b[0])) / 2);
              return (
                <g key={tr.id} className={`tbox r-${r ?? 'unset'}`} onClick={() => tap(tr.id)}>
                  <rect x={b[0] - pad} y={b[1] - pad} width={b[2] - b[0] + 2 * pad} height={b[3] - b[1] + 2 * pad} className="hit" />
                  <rect x={b[0]} y={b[1]} width={b[2] - b[0]} height={b[3] - b[1]} rx={W * 0.004} vectorEffect="non-scaling-stroke" />
                  {r && r !== 'none' && <text x={(b[0] + b[2]) / 2} y={Math.max(b[1] - H * 0.012, H * 0.035)} fontSize={H * 0.034} textAnchor="middle">{t.roles[r]}</text>}
                </g>
              );
            })}
          </svg>
        </div>
        <div className="row">
          <button className="btn small" disabled={frame <= 0} onClick={() => setFrame((f) => f - 1)}>{t.prevFrame}</button>
          <input className="grow" type="range" min={0} max={sel.keyframes.length - 1} value={frame} onChange={(e) => setFrame(Number(e.target.value))} aria-label={t.frame} />
          <button className="btn small" disabled={frame >= sel.keyframes.length - 1} onClick={() => setFrame((f) => f + 1)}>{t.nextFrame}</button>
          <span className="muted small" dir="ltr">{kf ? clock(kf.t) : ''}</span>
        </div>
      </div>

      <div className="card stack">
        {tracks.length > 4 && <p className="muted small">{t.fragmentsHint}</p>}
        <ul className="people">
          {tracks.map((tr, i) => (
            <li key={tr.id} className={`r-${assign[tr.id] ?? 'unset'}`}>
              <button className="thumb" onClick={() => { const k = sel.keyframes.findIndex((x) => boxAt(tr, x.t)); if (k >= 0) setFrame(k); }}>
                {tr.thumb && urls[tr.thumb.file] ? <img src={urls[tr.thumb.file]} alt="" /> : <span />}
              </button>
              <div className="grow">
                <div>{fill(t.person, { n: i + 1 })}</div>
                <div className="muted small">{fill(t.seenRange, { s: clock(tr.start), e: clock(tr.end) })}</div>
              </div>
              <select value={assign[tr.id] ?? 'none'} onChange={(e) => setRole(tr.id, e.target.value as Role | 'none')} aria-label={fill(t.person, { n: i + 1 })}>
                <option value="none">{t.roles.none}</option>
                <option value="me">{t.roles.me}</option>
                <option value="partner">{t.roles.partner}</option>
                <option value="opp1">{t.roles.opp1} 1</option>
                <option value="opp2">{t.roles.opp2} 2</option>
              </select>
            </li>
          ))}
        </ul>
        {err && <p className="notice error" role="alert">{err}</p>}
        <button className="btn primary big" disabled={!hasMe || saving} onClick={save}>{hasPartner || !hasMe ? t.confirmIdentity : t.noPartner}</button>
        {onCancel && <button className="btn" onClick={onCancel}>{t.cancel}</button>}
      </div>
    </div>
  );
}
