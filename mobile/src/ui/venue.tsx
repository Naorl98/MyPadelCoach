// A venue as its community sees it: the verified details, the quick actions (each shown only when it has
// somewhere to go), and the report of a wrong detail. Every action opens a stored link; the app never asks a
// maps or places service about a venue.
import { useState } from 'react';
import { Modal, Platform, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Linking from 'expo-linking';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { utcToIsrael } from '@/legacy/shared/time';
import { formatPhone } from '@/legacy/shared/venue';
import { errorText, fill, useApp } from '../lib/app';
import { LOCAL } from '../lib/strings';
import { bookingAction, navOptions, openFirst } from '../lib/venueLinks';
import { Btn, C, Chip, Field, Section, IconBtn, Notice, Row, Small, Txt, useDir } from './kit';
import { venuesApi, type Venue, type VenueCommunity, type VenueDetailKey, type VenueReportField } from '@/features/venues';

const REPORT_FIELDS: VenueReportField[] = ['phone', 'address', 'booking', 'website', 'closed', 'other'];
const day = (ms: number) => { const s = utcToIsrael(ms); return `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`; };

type V = ReturnType<typeof useApp>['x']['venue'];
export const membersText = (v: V, n: number) => (n === 0 ? v.member0 : n === 1 ? v.member1 : fill(v.members, { n }));
export const openGamesText = (v: V, n: number) => (n === 0 ? '' : n === 1 ? v.openGame1 : fill(v.openGames, { n }));
export const communityLine = (v: V, c: Pick<VenueCommunity, 'members' | 'openGames'>) => [membersText(v, c.members), openGamesText(v, c.openGames)].filter(Boolean).join(' · ');

/** Booking, calling, navigating, and (inside the community) proposing a game, which is a different thing from booking. */
export function VenueActions({ venue, onPropose }: { venue: Venue; onPropose?: () => void }) {
  const { x, locale } = useApp();
  const v = x.venue;
  const { row } = useDir();
  const insets = useSafeAreaInsets();
  const [nav, setNav] = useState(false);
  const [failed, setFailed] = useState(false);
  const booking = bookingAction(venue);
  const places = navOptions(venue, Platform.OS);
  const open = async (urls: string[]) => { setFailed(!(await openFirst(urls, (u) => Linking.openURL(u)))); };
  if (!booking && !venue.phoneHref && !places.length && !onPropose) return null;
  return (
    <View style={{ gap: 8 }}>
      <Row wrap>
        {!!booking && <Btn small kind="primary" icon={booking.kind === 'book' ? 'calendar-outline' : 'open-outline'} label={booking.kind === 'book' ? v.book : v.site} testID="venue-book" onPress={() => void open(booking.urls)} />}
        {!!venue.phoneHref && <Btn small icon="call-outline" label={v.call} testID="venue-call" onPress={() => void open([venue.phoneHref as string])} />}
        {places.length > 0 && <Btn small icon="navigate-outline" label={v.navigate} testID="venue-navigate" onPress={() => setNav(true)} />}
        {!!onPropose && <Btn small icon="tennisball-outline" label={v.propose} testID="venue-propose" onPress={onPropose} />}
      </Row>
      {booking?.kind === 'book' && !!venue.details.booking_url?.shared && <Small>{v.sharedBooking}</Small>}
      {failed && <Small tone="danger">{LOCAL[locale].venue.openFailed}</Small>}
      <Modal visible={nav} transparent animationType="slide" onRequestClose={() => setNav(false)}>
        <Pressable style={{ flex: 1, backgroundColor: C.backdrop }} onPress={() => setNav(false)} accessibilityLabel={x.shell.close} />
        <View accessibilityViewIsModal style={{ backgroundColor: C.card, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingBottom: insets.bottom + 16, gap: 8 }} testID="venue-nav-sheet">
          <View style={{ flexDirection: row, alignItems: 'center' }}><Txt weight="800" size={18} style={{ flex: 1 }}>{v.navigate}</Txt><IconBtn name="close" label={x.shell.close} onPress={() => setNav(false)} /></View>
          {places.map((p) => <Btn key={p.app} icon={p.app === 'web' ? 'globe-outline' : 'navigate-outline'} label={v.navWith[p.app]} onPress={() => { setNav(false); void open(p.app === 'web' ? [p.url] : [p.url, places[places.length - 1].url]); }} />)}
        </View>
      </Modal>
    </View>
  );
}

/** "פרטי המתחם": only what somebody verified, each with who it came from and when it was last checked. */
export function VenueDetails({ venue }: { venue: Venue }) {
  const { x } = useApp();
  const v = x.venue;
  const { row } = useDir();
  const meta = (...keys: VenueDetailKey[]) => {
    const d = keys.map((k) => venue.details[k]).find(Boolean);
    return d ? [v.source[d.source] ?? '', d.verifiedAt ? fill(v.verifiedOn, { date: day(d.verifiedAt) }) : ''].filter(Boolean).join(' · ') : '';
  };
  const line = (key: string, label: string, value: string, info: string, ltr?: boolean, onPress?: () => void) => (
    <View key={key} style={{ flexDirection: row, gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: C.line }}>
      <Txt tone="muted" size={14.5} style={{ width: 64 }}>{label}</Txt>
      <View style={{ flex: 1, gap: 2 }}>
        {onPress ? <Pressable accessibilityRole="link" onPress={onPress}><Txt size={15.5} tone="accent" ltr={ltr} numberOfLines={2}>{value}</Txt></Pressable> : <Txt size={15.5} ltr={ltr} num={ltr} selectable>{value}</Txt>}
        {!!info && <Small>{info}</Small>}
      </View>
    </View>
  );
  const booking = meta('booking_url', 'booking_app_url');
  const rows = [
    venue.address ? line('address', v.address, venue.address, meta('address', 'location')) : !!venue.location && line('location', v.location, '✓', meta('location')),
    !!venue.phone && line('phone', v.phone, formatPhone(venue.phone), meta('phone'), true),
    !!venue.website && line('website', v.website, venue.website.replace(/^https?:\/\//, '').replace(/\/$/, ''), meta('website'), true, () => void Linking.openURL(venue.website as string).catch(() => undefined)),
    venue.booking === 'book' && !!booking && line('booking', v.booking, v.book, booking),
  ].filter(Boolean);
  return (
    <View style={{ gap: 6 }} testID="venue-details">
      {!!venue.description && <Txt size={15}>{venue.description}</Txt>}
      {venue.courtsN !== null && venue.courtsN > 0 && <Small>{fill(v.courts, { n: venue.courtsN })}</Small>}
      {rows.length === 0 && !venue.description ? <Small>{v.noDetails}</Small> : <View>{rows}</View>}
      {venue.attribution === 'osm' && <Small ltr>{v.osm}</Small>}
    </View>
  );
}

/** "דווחו על פרט שגוי": which detail, and a note. */
export function VenueReport({ venueId }: { venueId: string }) {
  const { t, x } = useApp();
  const v = x.venue;
  const [open, setOpen] = useState(false);
  const [field, setField] = useState<VenueReportField | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const send = async () => {
    if (!field) return;
    setBusy(true); setMsg(null);
    try { await venuesApi.venueReport(venueId, field, note.trim() || undefined); setOpen(false); setField(null); setNote(''); setMsg({ ok: true, text: v.reportThanks }); }
    catch (e) { setMsg({ ok: false, text: errorText(e, t, v.errors) }); } finally { setBusy(false); }
  };
  return (
    <View style={{ gap: 8 }}>
      {!open && <Btn small kind="ghost" icon="flag-outline" label={v.report} testID="venue-report" onPress={() => { setOpen(true); setMsg(null); }} />}
      {open && (
        <Section>
          <Txt weight="700">{v.report}</Txt>
          <Row wrap>{REPORT_FIELDS.map((f) => <Chip key={f} label={v.reportField[f]} on={field === f} onPress={() => setField(f)} />)}</Row>
          <Field label={v.reportNote} value={note} onChangeText={setNote} maxLength={300} multiline />
          <Row>
            <Btn small kind="primary" label={v.reportSend} disabled={!field} busy={busy} onPress={() => void send()} />
            <Btn small label={t.cancel} disabled={busy} onPress={() => setOpen(false)} />
          </Row>
        </Section>
      )}
      {!!msg && <Notice tone={msg.ok ? 'good' : 'error'}>{msg.text}</Notice>}
    </View>
  );
}

/** A small "closed" / "joined" / "muted" mark next to a venue name. */
export function VenueMark({ icon, children, tone = 'muted' }: { icon: keyof typeof Ionicons.glyphMap; children: string; tone?: 'muted' | 'accent' | 'warn' }) {
  const { row } = useDir();
  return (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 4, backgroundColor: tone === 'accent' ? C.accentSoft : tone === 'warn' ? C.warnSoft : C.sunken, borderRadius: 999, paddingHorizontal: 8, paddingVertical: 2 }}>
      <Ionicons name={icon} size={12} color={C[tone]} />
      <Txt size={12.5} tone={tone}>{children}</Txt>
    </View>
  );
}
