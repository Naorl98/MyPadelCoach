// A game card for a conversation: where, when (Israel time), how many players. It coordinates who comes; it books nothing.
// Inside a venue community the place is that venue and cannot be changed; a court number and a level may be added.
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { israelToUtc, utcToIsrael } from '@/legacy/shared/time';
import { GAME_LEVELS } from '@/legacy/shared/venue';
import { errorText, fill, useApp } from '../../../lib/app';
import { LOCAL } from '../../../lib/strings';
import { Btn, C, Section, Chip, Field, Notice, Row, Screen, Txt } from '../../../ui/kit';
import { chatApi } from '@/features/chat';
import { venuesApi, type Court } from '@/features/venues';

export default function GameForm() {
  const p = useLocalSearchParams<{ conv: string; game?: string; courtId?: string; courtName?: string; at?: string; capacity?: string; note?: string; venue?: string; courtNo?: string; level?: string }>();
  const { t, x, locale } = useApp();
  const g = x.game, v = x.venue;
  /** the name of the venue whose community this is; then the place is fixed */
  const venue = p.venue || null;
  const start = p.at ?? utcToIsrael(Date.now() + 26 * 3600_000).slice(0, 14) + '00';
  const [court, setCourt] = useState<{ id: string; name: string } | null>(p.courtId ? { id: p.courtId, name: p.courtName ?? '' } : null);
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Court[]>([]);
  const [date, setDate] = useState(start.slice(0, 10));
  const [time, setTime] = useState(start.slice(11, 16));
  const [capacity, setCapacity] = useState(Number(p.capacity) || 4);
  const [note, setNote] = useState(p.note ?? '');
  const [courtNo, setCourtNo] = useState(p.courtNo ?? '');
  const [level, setLevel] = useState(p.level ?? '');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (court || venue) return;
    let live = true;
    const id = setTimeout(() => { venuesApi.courts(q.trim()).then((r) => { if (live) setFound(r.courts.slice(0, 8)); }).catch(() => undefined); }, 250);
    return () => { live = false; clearTimeout(id); };
  }, [q, court, venue]);

  const startsAt = `${date.trim()}T${time.trim()}`;
  const valid = (!!court || !!venue) && israelToUtc(startsAt) !== null;
  const save = async () => {
    if (!court && !venue) return;
    setBusy(true); setErr(null);
    try {
      // in a community no court is sent: the server places the proposal at the community's venue
      const body = venue ? { startsAt, capacity, note: note.trim(), courtNo: courtNo.trim() || null, level: level.trim() || null } : { courtId: (court as { id: string }).id, startsAt, capacity, note: note.trim() };
      if (p.game) await chatApi.gameEdit(p.game, body); else await chatApi.gameCreate(p.conv, body);
      router.back();
    } catch (e) { setErr(errorText(e, t, { ...v.errors, ...g.errors })); } finally { setBusy(false); }
  };
  return (
    <Screen tabs title={p.game ? g.edit : g.create} footer={<Btn kind="primary" busy={busy} disabled={!valid} label={p.game ? g.save : g.publish} onPress={() => void save()} />}>
      <Notice>{venue ? v.proposeHint : g.purpose}</Notice>
      <Section>
        {venue ? (
          <>
            <Txt weight="700">{fill(v.venueFixed, { name: venue })}</Txt>
            <Field label={`${v.courtNo} ${g.optional}`} value={courtNo} onChangeText={setCourtNo} maxLength={12} autoCorrect={false} testID="game-court-no" />
          </>
        ) : court ? (
          <Row><Txt weight="700" style={{ flex: 1 }}>{court.name}</Txt><Btn small kind="ghost" icon="close" label={g.court} onPress={() => setCourt(null)} /></Row>
        ) : (
          <>
            <Field label={g.court} value={q} onChangeText={setQ} autoCorrect={false} />
            <View>{found.map((c) => (
              <Pressable key={c.id} accessibilityRole="button" onPress={() => setCourt({ id: c.id, name: c.name })} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.line }}>
                <Txt>{c.name}{c.city ? `, ${c.city}` : ''}</Txt>
              </Pressable>
            ))}</View>
          </>
        )}
      </Section>
      <Section>
        <Row>
          <View style={{ flex: 3 }}><Field label={g.when} hint="YYYY-MM-DD" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" autoCorrect={false} ltr maxLength={10} /></View>
          <View style={{ flex: 2 }}><Field label={g.israelTime} hint="HH:MM" value={time} onChangeText={setTime} keyboardType="numbers-and-punctuation" autoCorrect={false} ltr maxLength={5} /></View>
        </Row>
        <Txt weight="600">{g.players}</Txt>
        <Row wrap>{[2, 4, 6, 8].map((n) => <Chip key={n} label={String(n)} on={capacity === n} onPress={() => setCapacity(n)} />)}</Row>
        {!!venue && (
          <>
            <Txt weight="600">{`${v.level} ${g.optional}`}</Txt>
            <Row wrap>{GAME_LEVELS.map((l) => <Chip key={l} label={l} on={level === l} onPress={() => setLevel(level === l ? '' : l)} />)}</Row>
            <Field label={LOCAL[locale].venue.levelOther} value={GAME_LEVELS.includes(level) ? '' : level} onChangeText={setLevel} maxLength={24} testID="game-level" />
          </>
        )}
        <Field label={`${g.note} ${g.optional}`} value={note} onChangeText={setNote} maxLength={200} multiline />
      </Section>
      {!!err && <Notice tone="error">{err}</Notice>}
    </Screen>
  );
}
