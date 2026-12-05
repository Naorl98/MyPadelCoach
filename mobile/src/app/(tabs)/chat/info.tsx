// Conversation details: members, inviting, renaming and leaving a group; blocking and reporting in a direct chat.
// A venue community has no owner: its members are listed as the server gives them, and it can be muted or left.
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { errorText, fill, useApp } from '../../../lib/app';
import { LOCAL } from '../../../lib/strings';
import { Avatar, Btn, Section, Chip, Field, H2, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { confirm } from '../../../ui/market';
import { membersText } from '../../../ui/venue';
import { convTitle } from './index';
import { chatApi, type ConvInfo } from '@/features/chat';
import { safetyApi, type ReportReason } from '@/features/safety';
import { venuesApi } from '@/features/venues';

const REASONS: ReportReason[] = ['abuse', 'spam', 'privacy', 'other'];
const names = (s: string) => s.split(/[\s,]+/).map((v) => v.replace(/^@/, '')).filter(Boolean);

export default function ChatInfo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, x, locale } = useApp();
  const ch = x.chat;
  const { row } = useDir();
  const [info, setInfo] = useState<ConvInfo | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [invite, setInvite] = useState('');
  const [reason, setReason] = useState<ReportReason | null>(null);
  const deleted = locale === 'he' ? 'חשבון שנמחק' : 'Deleted account';
  const load = useCallback(async () => {
    try { const r = await chatApi.chat(id); setInfo(r); setTitle(r.title); } catch (e) { setErr(errorText(e, t, ch.errors)); }
  }, [id, t, ch.errors]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const run = async (f: () => Promise<string | void>, done?: string) => {
    setErr(null); setOk(null);
    try { const note = await f(); if (note) setErr(note); else if (done) setOk(done); await load(); } catch (e) { setErr(errorText(e, t, ch.errors)); }
  };
  if (!info) return <Screen tabs title={ch.info}>{err ? <Notice tone="error">{err}</Notice> : <Loading label={t.loading} />}</Screen>;
  const venue = info.kind === 'group' ? info.venue ?? null : null;
  const owner = info.kind === 'group' && info.role === 'owner' && !venue;
  const peer = info.peer;
  const reasons = x.post.reasons as Record<string, string>;
  const leave = async () => {
    if (!(await confirm(venue ? x.venue.leave : ch.leave, venue ? x.venue.leaveConfirm : ch.leaveConfirm, venue ? x.venue.leave : ch.leave, t.cancel, true))) return;
    try { if (venue) await venuesApi.venueLeave(venue.id); else await chatApi.chatLeave(id); router.dismissTo('/chat'); } catch (e) { setErr(errorText(e, t, ch.errors)); }
  };
  return (
    <Screen tabs title={convTitle(info, deleted)}>
      {!!err && <Notice tone="error">{err}</Notice>}
      {!!ok && <Notice tone="good">{ok}</Notice>}
      {info.kind === 'group' ? (
        <>
          <H2>{venue ? `${LOCAL[locale].venue.membersList} · ${membersText(x.venue, info.membersCount)}` : `${ch.members} · ${fill(ch.membersN, { n: info.membersCount })}`}</H2>
          {!!venue && info.members.length < info.membersCount && <Small>{fill(LOCAL[locale].venue.membersShown, { n: info.members.length, total: info.membersCount })}</Small>}
          <Section style={{ gap: 0 }}>
            {info.members.map((m, i) => (
              <View key={m.username ?? i} style={{ flexDirection: row, alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                <Pressable accessibilityRole="button" disabled={!m.username} onPress={() => router.push(`/me/u/${m.username}`)} style={{ flexDirection: row, alignItems: 'center', gap: 10, flex: 1 }}>
                  <Avatar url={null} name={m.name ?? m.username} size={34} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="600" numberOfLines={1}>{m.name ?? m.username ?? deleted}</Txt>
                    <Small>{[m.role === 'owner' ? ch.owner : '', m.state === 'invited' ? ch.invitedTag : ''].filter(Boolean).join(' · ')}</Small>
                  </View>
                </Pressable>
                {owner && !m.me && !!m.username && <Btn small kind="ghost" label={ch.remove} onPress={() => void run(async () => { await chatApi.chatRemove(id, m.username as string); })} />}
              </View>
            ))}
          </Section>
          {owner && (
            <Section>
              <Field label={ch.invite} hint={ch.groupMembersHint} value={invite} onChangeText={setInvite} autoCapitalize="none" autoCorrect={false} ltr />
              <Btn label={ch.invite} disabled={!invite.trim()} onPress={() => void run(async () => {
                const r = await chatApi.chatInvite(id, names(invite));
                setInvite('');
                return r.skipped.length ? fill(ch.skipped, { names: r.skipped.join(', ') }) : undefined;
              })} />
              <Field label={ch.rename} value={title} onChangeText={setTitle} maxLength={60} />
              <Btn label={ch.rename} disabled={!title.trim() || title.trim() === info.title} onPress={() => void run(async () => { await chatApi.chatRename(id, title.trim()); })} />
            </Section>
          )}
          {!!venue && info.state === 'active' && <Btn icon={info.muted ? 'notifications-outline' : 'notifications-off-outline'} label={info.muted ? x.venue.unmute : x.venue.mute} testID="venue-mute" onPress={() => void run(async () => { await venuesApi.venueMute(venue.id, !info.muted); })} />}
          {info.state === 'active' && <Btn kind="danger" label={venue ? x.venue.leave : ch.leave} onPress={() => void leave()} />}
        </>
      ) : peer?.username ? (
        <>
          <Btn icon="person-outline" label={ch.profile} onPress={() => router.push(`/me/u/${peer.username}`)} />
          <Section>
            <Btn kind={peer.blocked ? 'plain' : 'danger'} label={peer.blocked ? ch.unblock : ch.block} onPress={() => void run(async () => { await safetyApi.block(peer.username as string, !peer.blocked); })} />
            <Small>{ch.blockNote}</Small>
          </Section>
          <Section>
            <Txt weight="700">{ch.reportUser}</Txt>
            <Row wrap>{REASONS.map((r) => <Chip key={r} label={reasons[r] ?? r} on={reason === r} onPress={() => setReason(r)} />)}</Row>
            <Btn label={ch.report} disabled={!reason} onPress={() => void run(async () => { await safetyApi.report('user', peer.username as string, reason as ReportReason); }, ch.reported)} />
          </Section>
        </>
      ) : <Small>{deleted}</Small>}
    </Screen>
  );
}
