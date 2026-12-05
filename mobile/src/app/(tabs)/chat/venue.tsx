// A venue before joining its community: what is verified about it, how many members and open match proposals,
// and the way in. Messages and member names are not available here; the server gives them to members only.
import { useCallback, useState } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { errorText, useApp } from '../../../lib/app';
import { Btn, Card, H1, Loading, Notice, Row, Screen, Small } from '../../../ui/kit';
import { VenueActions, VenueDetails, VenueMark, VenueReport, communityLine } from '../../../ui/venue';
import { venuesApi, type Venue, type VenueCommunity } from '@/features/venues';

export default function VenuePage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, x } = useApp();
  const v = x.venue;
  const [venue, setVenue] = useState<(Venue & { community: VenueCommunity }) | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    try { setVenue((await venuesApi.venue(id)).venue); setErr(null); } catch (e) { setErr(errorText(e, t, v.errors)); }
  }, [id, t, v.errors]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const join = async () => {
    setBusy(true); setErr(null);
    try { const r = await venuesApi.venueJoin(id); router.replace(`/chat/${r.conversationId}`); }
    catch (e) { setErr(errorText(e, t, v.errors)); void load(); } finally { setBusy(false); }
  };
  if (!venue) return <Screen tabs title={v.title}>{err ? <><Notice tone="error">{err}</Notice><Btn label={t.retry} onPress={() => void load()} /></> : <Loading label={t.loading} />}</Screen>;
  const c = venue.community;
  return (
    <Screen tabs title={venue.name} onRefresh={() => void load()} refreshing={false}>
      <Row wrap><H1>{venue.name}</H1>{!!venue.closed && <VenueMark icon="lock-closed" tone="warn">{v.closed}</VenueMark>}{c.joined && <VenueMark icon="checkmark" tone="accent">{v.joined}</VenueMark>}</Row>
      {!!venue.city && <Small>{venue.city}</Small>}
      <Small>{communityLine(v, c)}</Small>
      <VenueActions venue={venue} />
      <Card><VenueDetails venue={venue} /></Card>
      {!!err && <Notice tone="error">{err}</Notice>}
      {c.joined && c.id ? <Btn kind="primary" icon="chatbubbles-outline" label={v.openChat} testID="venue-open-chat" onPress={() => router.replace(`/chat/${c.id}`)} />
        : c.banned ? <Notice tone="warn">{v.banned}</Notice>
        : venue.closed ? <Notice tone="warn">{v.closedNote}</Notice> : (
          <>
            <Small>{v.preJoin}</Small>
            <Btn kind="primary" icon="people-outline" label={v.join} busy={busy} testID="venue-join" onPress={() => void join()} />
          </>
        )}
      <VenueReport venueId={venue.id} />
    </Screen>
  );
}
