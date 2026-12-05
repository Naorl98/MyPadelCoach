// "Which one is you?": the member taps themself and their partner on a frame of the video. Same rules as the
// website's picker (web/src/client/components/IdentityPicker.tsx); the roles are saved through the same API.
import { useEffect, useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import type { Identity, Role } from '../../../web/src/shared/coach/types';
import type { Selection, SelectionTrack } from '../../../web/src/client/api';
import { autoTeam, together, type Assign } from '../../../web/src/client/teamFill';
import { identityOfEntries, isCandidate, pickableTracks, playerEntries } from '../../../web/src/client/slots';
import { api, client, fill, useApp } from '../lib/app';
import { Btn, C, Card, Chip, H2, Loading, Notice, Row, Small, Txt, useDir } from './kit';
import { clock } from './coachParts';

const ROLES: Role[] = ['me', 'partner', 'opp1', 'opp2'];
// Marks drawn over the video frame, always on black with black lettering: light tints, readable on footage.
export const ROLE_COLOR: Record<Role | 'unset', string> = { me: '#8FD3B4', partner: '#A9CDEE', opp1: '#EDC987', opp2: '#EDC987', unset: '#FFFFFF' };

/** Box of a track at time t (nearest sample within 1.5 s), from the ~1 Hz selection path. */
export function boxAt(tr: SelectionTrack, t: number): number[] | null {
  let best: number[] | null = null, bd = 1.5;
  for (const p of tr.path) { const d = Math.abs(p[0] - t); if (d <= bd) { bd = d; best = p.slice(1); } }
  return best;
}

/** Fill in opponents automatically: on-court tracks on the other side of the net from "me". */
function autoOpponents(tracks: SelectionTrack[], a: Assign): Assign {
  const out: Assign = { ...a };
  const meId = Number(Object.keys(a).find((k) => a[Number(k)] === 'me'));
  const me = tracks.find((v) => v.id === meId);
  if (!me?.side) return out;
  const opp: Record<'opp1' | 'opp2', SelectionTrack[]> = { opp1: [], opp2: [] };
  for (const tr of tracks.filter((v) => v.side && v.side !== me.side && isCandidate(v) && v.end - v.start >= 2 && !(v.id in a)).sort((p, q) => q.n - p.n)) {
    const slot = !opp.opp1.some((o) => together(o, tr)) ? 'opp1' : !opp.opp2.some((o) => together(o, tr)) ? 'opp2' : null;
    if (slot) { opp[slot].push(tr); out[tr.id] = slot; }
  }
  return out;
}

export function IdentityPicker({ videoId, initial, width, onDone, onCancel }: { videoId: string; initial: Identity | null; width: number; onDone: () => void; onCancel?: () => void }) {
  const { t } = useApp();
  const { row } = useDir();
  const [sel, setSel] = useState<Selection | null>(null);
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [frame, setFrame] = useState(0);
  const [assign, setAssign] = useState<Assign>(() => {
    const a: Assign = {};
    if (initial) for (const r of ROLES) for (const id of initial[r] ?? []) a[id] = r;
    return a;
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const s = await api.selection(videoId);
        const names = [...s.keyframes.map((k) => k.file), ...(s.tracks.map((v) => v.thumb?.file).filter(Boolean) as string[])];
        const u: Record<string, string> = {};
        for (let i = 0; i < names.length; i += 150) Object.assign(u, (await api.mediaUrls(videoId, names.slice(i, i + 150))).urls);
        if (!live) return;
        setUrls(u); setSel(s);
        // start on the keyframe where the most candidate players are visible
        const grouped = playerEntries(s);
        const cands = grouped ? grouped.tracks : s.tracks.filter(isCandidate);
        let best = 0, bn = -1;
        // most players in view; among equals, the moment the analysis found clearest (a moment of play)
        s.keyframes.forEach((k, i) => { const n = cands.filter((v) => boxAt(v, k.t)).length - (s.picker_t != null ? Math.min(0.9, Math.abs(k.t - s.picker_t) / 100) : 0); if (n > bn) { bn = n; best = i; } });
        setFrame(best);
        // roles saved earlier are per fragment; the picker works per player
        if (grouped && initial) {
          const a: Assign = {};
          for (const r of ROLES) for (const id of initial[r] ?? []) { const e = grouped.entryOf(id); if (e !== null) a[e] = r; }
          setAssign(a);
        }
      } catch { if (live) setErr(t.errors.generic); }
    })();
    return () => { live = false; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId, t.errors.generic]);

  // candidates: tracked for at least 2 s; people who never enter the court are listed last
  // the players the analysis found (at most four); older videos fall back to track fragments of the filmed court.
  // People on neighbouring courts are never offered.
  const grouped = useMemo(() => (sel ? playerEntries(sel) : null), [sel]);
  const tracks = useMemo(() => grouped?.tracks ?? pickableTracks(sel?.tracks ?? []), [sel, grouped]);
  if (!sel) return err ? <Notice tone="error">{err}</Notice> : <Loading label={t.loading} />;
  const W = sel.video.width || 16, H = sel.video.height || 9;
  const k = width / W, fh = (width * H) / W;
  const src = (file: string | undefined) => (file && urls[file] ? { uri: client.url(urls[file]), headers: client.authHeaders() } : null);
  const kf = sel.keyframes[frame];

  if (!tracks.length) return (
    <Card>
      <H2>{t.noPlayersTitle}</H2>
      {!!sel.keyframes[0] && <Image source={src(sel.keyframes[0].file)} style={{ width: width - 32, height: ((width - 32) * H) / W, borderRadius: 10, backgroundColor: C.black }} contentFit="contain" />}
      <Txt>{t.noPlayersBody}</Txt>
      <Small>{t.noPlayersTips}</Small>
      <Row>
        <Btn label={t.noPlayersCta} onPress={() => router.push('/coach/new')} />
        {onCancel && <Btn kind="ghost" label={t.cancel} onPress={onCancel} />}
      </Row>
    </Card>
  );
  const hasMe = Object.values(assign).includes('me');
  const hasPartner = Object.values(assign).includes('partner');

  const tap = (id: number) => {
    setErr(null);
    setAssign((a) => {
      const cur = a[id];
      let next: Assign = { ...a };
      // un-choosing "me" clears every fragment of that player, so the next tap really chooses a new "me"
      if (cur === 'me') { for (const key of Object.keys(next)) if (next[Number(key)] === 'me') delete next[Number(key)]; return next; }
      const hasMeNow = Object.values(a).includes('me');
      // grouped players: tapping the partner means "that one is me", and the two swap
      if (cur === 'partner' && hasMeNow && grouped) { for (const key of Object.keys(next)) { const r = next[Number(key)]; if (r === 'me') next[Number(key)] = 'partner'; else if (r === 'partner') next[Number(key)] = 'me'; } return next; }
      if (cur === 'partner' && hasMeNow) { delete next[id]; return next; }
      if (hasMeNow) { next[id] = 'partner'; return autoTeam(tracks, next); }
      // "I am the one marked as partner": that player (all fragments) becomes "me"; opponents stay as they are
      if (cur === 'partner') { for (const key of Object.keys(next)) if (next[Number(key)] === 'partner') next[Number(key)] = 'me'; return next; }
      // choosing someone who had another role as "me" switches the player: the roles around the previous one no longer hold
      if (cur && cur !== 'none') next = {};
      next[id] = 'me';
      // with grouped players the partner is the other one on my side: suggested, and one tap changes it
      const withOpp = autoOpponents(tracks, next);
      const mate = grouped ? tracks.filter((v) => v.side === tracks.find((x) => x.id === id)?.side && v.id !== id) : [];
      if (mate.length === 1) withOpp[mate[0].id] = 'partner';
      return withOpp;
    });
  };
  // the list below the picture: each tap moves the person to the next role
  const cycle = (id: number) => setAssign((a) => {
    const order: (Role | 'none')[] = ['none', 'me', 'partner', 'opp1', 'opp2'];
    return { ...a, [id]: order[(order.indexOf(a[id] ?? 'none') + 1) % order.length] };
  });
  const roleLabel = (r: Role | 'none' | undefined) => (!r || r === 'none' ? t.roles.none : r === 'opp1' ? `${t.roles.opp1} 1` : r === 'opp2' ? `${t.roles.opp2} 2` : t.roles[r]);

  const save = async () => {
    const idn: Identity = identityOfEntries(assign, grouped?.expand ?? ((id: number) => [id]));
    if (!idn.me.length) return setErr(t.identityNeedMe);
    setSaving(true);
    try { await api.setIdentity(videoId, idn); onDone(); } catch { setErr(t.errors.generic); setSaving(false); }
  };

  return (
    <View style={{ gap: 14 }}>
      <View style={{ paddingHorizontal: 16, gap: 8 }}>
        <H2>{t.identityTitle}</H2>
        <Small>{t.identityHint}</Small>
        <Row>
          <Txt weight="700" tone="accent" style={{ flex: 1 }}>{!hasMe ? t.pickMe : !hasPartner ? t.pickPartner : '✓'}</Txt>
          {Object.values(assign).some((r) => r !== 'none') && <Btn small label={t.resetIdentity} onPress={() => setAssign({})} />}
        </Row>
      </View>
      {/* picture coordinates never mirror: the frame is laid out left to right in both languages */}
      <View testID="identity-frame" style={{ width, height: fh, backgroundColor: C.black, direction: 'ltr' }}>
        {!!kf && <Image source={src(kf.file)} style={{ width, height: fh }} contentFit="fill" />}
        {!!kf && tracks.map((tr) => {
          const b = boxAt(tr, kf.t);
          if (!b) return null;
          const r = assign[tr.id];
          const color = ROLE_COLOR[r && r !== 'none' ? r : 'unset'];
          // generous tap target for the small far-side players
          const bw = (b[2] - b[0]) * k, bh = (b[3] - b[1]) * k;
          const pad = Math.max(4, (44 - bw) / 2);
          return (
            <Pressable key={tr.id} accessibilityRole="button" accessibilityLabel={roleLabel(r)} onPress={() => tap(tr.id)}
              style={{ position: 'absolute', left: b[0] * k - pad, top: b[1] * k - pad, width: bw + 2 * pad, height: bh + 2 * pad, padding: pad }}>
              <View style={{ flex: 1, borderWidth: 2, borderColor: color, borderRadius: 4 }} />
              {!!r && r !== 'none' && <Txt size={11} weight="800" style={{ position: 'absolute', top: -6, alignSelf: 'center', color: C.black, backgroundColor: color, paddingHorizontal: 4, borderRadius: 4, overflow: 'hidden' }}>{t.roles[r]}</Txt>}
            </Pressable>
          );
        })}
      </View>
      <View style={{ flexDirection: 'row', direction: 'ltr', alignItems: 'center', gap: 8, paddingHorizontal: 16 }}>
        <Btn small icon="chevron-back" label={t.prevFrame} disabled={frame <= 0} onPress={() => setFrame((f) => f - 1)} />
        <Txt ltr tone="muted" center style={{ flex: 1 }}>{kf ? `${clock(kf.t)}  ·  ${frame + 1}/${sel.keyframes.length}` : ''}</Txt>
        <Btn small icon="chevron-forward" label={t.nextFrame} disabled={frame >= sel.keyframes.length - 1} onPress={() => setFrame((f) => f + 1)} />
      </View>
      <View style={{ paddingHorizontal: 16, gap: 10 }}>
        <Card>
          {tracks.length > 4 && <Small>{t.fragmentsHint}</Small>}
          {tracks.map((tr, i) => {
            const r = assign[tr.id];
            return (
              <View key={tr.id} style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
                <Pressable accessibilityRole="button" accessibilityLabel={fill(t.person, { n: i + 1 })} onPress={() => { const at = sel.keyframes.findIndex((v) => boxAt(tr, v.t)); if (at >= 0) setFrame(at); }}>
                  <Image source={src(tr.thumb?.file)} style={{ width: 44, height: 60, borderRadius: 8, backgroundColor: C.sunken, borderWidth: 2, borderColor: r && r !== 'none' ? ROLE_COLOR[r] : C.line }} contentFit="cover" />
                </Pressable>
                <View style={{ flex: 1 }}>
                  <Txt weight="600">{fill(t.person, { n: i + 1 })}</Txt>
                  <Small>{fill(t.seenRange, { s: clock(tr.start), e: clock(tr.end) })}</Small>
                </View>
                <Chip label={roleLabel(r)} on={!!r && r !== 'none'} onPress={() => cycle(tr.id)} />
              </View>
            );
          })}
        </Card>
        {!!err && <Notice tone="error">{err}</Notice>}
        <Btn testID="identity-save" kind="primary" busy={saving} disabled={!hasMe} label={hasPartner || !hasMe ? t.confirmIdentity : t.noPartner} onPress={() => void save()} />
        {onCancel && <Btn label={t.cancel} onPress={onCancel} />}
      </View>
    </View>
  );
}
