// Conversation details: members, inviting, renaming and leaving a group; blocking and reporting in a direct chat.
import { useCallback, useState } from 'react';
import { Pressable, View } from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import type { ConvInfo, ReportReason } from '../../../../../web/src/client/api';
import { api, errorText, fill, useApp } from '../../../lib/app';
import { Avatar, Btn, Card, Chip, Field, H2, Loading, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { confirm } from '../../../ui/market';
import { convTitle } from './index';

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
    try { const r = await api.chat(id); setInfo(r); setTitle(r.title); } catch (e) { setErr(errorText(e, t, ch.errors)); }
  }, [id, t, ch.errors]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  const run = async (f: () => Promise<string | void>, done?: string) => {
    setErr(null); setOk(null);
    try { const note = await f(); if (note) setErr(note); else if (done) setOk(done); await load(); } catch (e) { setErr(errorText(e, t, ch.errors)); }
  };
  if (!info) return <Screen tabs title={ch.info}>{err ? <Notice tone="error">{err}</Notice> : <Loading label={t.loading} />}</Screen>;
  const owner = info.kind === 'group' && info.role === 'owner';
  const peer = info.peer;
  const reasons = x.post.reasons as Record<string, string>;
  const leave = async () => {
    if (!(await confirm(ch.leave, ch.leaveConfirm, ch.leave, t.cancel, true))) return;
    try { await api.chatLeave(id); router.dismissTo('/chat'); } catch (e) { setErr(errorText(e, t, ch.errors)); }
  };
  return (
    <Screen tabs title={convTitle(info, deleted)}>
      {!!err && <Notice tone="error">{err}</Notice>}
      {!!ok && <Notice tone="good">{ok}</Notice>}
      {info.kind === 'group' ? (
        <>
          <H2>{`${ch.members} · ${fill(ch.membersN, { n: info.membersCount })}`}</H2>
          <Card style={{ gap: 0 }}>
            {info.members.map((m, i) => (
              <View key={m.username ?? i} style={{ flexDirection: row, alignItems: 'center', gap: 10, paddingVertical: 8 }}>
                <Pressable accessibilityRole="button" disabled={!m.username} onPress={() => router.push(`/me/u/${m.username}`)} style={{ flexDirection: row, alignItems: 'center', gap: 10, flex: 1 }}>
                  <Avatar url={null} name={m.name ?? m.username} size={34} />
                  <View style={{ flex: 1 }}>
                    <Txt weight="600" numberOfLines={1}>{m.name ?? m.username ?? deleted}</Txt>
                    <Small>{[m.role === 'owner' ? ch.owner : '', m.state === 'invited' ? ch.invitedTag : ''].filter(Boolean).join(' · ')}</Small>
                  </View>
                </Pressable>
                {owner && !m.me && !!m.username && <Btn small kind="ghost" label={ch.remove} onPress={() => void run(async () => { await api.chatRemove(id, m.username as string); })} />}
              </View>
            ))}
          </Card>
          {owner && (
            <Card>
              <Field label={ch.invite} hint={ch.groupMembersHint} value={invite} onChangeText={setInvite} autoCapitalize="none" autoCorrect={false} ltr />
              <Btn label={ch.invite} disabled={!invite.trim()} onPress={() => void run(async () => {
                const r = await api.chatInvite(id, names(invite));
                setInvite('');
                return r.skipped.length ? fill(ch.skipped, { names: r.skipped.join(', ') }) : undefined;
              })} />
              <Field label={ch.rename} value={title} onChangeText={setTitle} maxLength={60} />
              <Btn label={ch.rename} disabled={!title.trim() || title.trim() === info.title} onPress={() => void run(async () => { await api.chatRename(id, title.trim()); })} />
            </Card>
          )}
          {info.state === 'active' && <Btn kind="danger" label={ch.leave} onPress={() => void leave()} />}
        </>
      ) : peer?.username ? (
        <>
          <Btn icon="person-outline" label={ch.profile} onPress={() => router.push(`/me/u/${peer.username}`)} />
          <Card>
            <Btn kind={peer.blocked ? 'plain' : 'danger'} label={peer.blocked ? ch.unblock : ch.block} onPress={() => void run(async () => { await api.block(peer.username as string, !peer.blocked); })} />
            <Small>{ch.blockNote}</Small>
          </Card>
          <Card>
            <Txt weight="700">{ch.reportUser}</Txt>
            <Row wrap>{REASONS.map((r) => <Chip key={r} label={reasons[r] ?? r} on={reason === r} onPress={() => setReason(r)} />)}</Row>
            <Btn label={ch.report} disabled={!reason} onPress={() => void run(async () => { await api.report('user', peer.username as string, reason as ReportReason); }, ch.reported)} />
          </Card>
        </>
      ) : <Small>{deleted}</Small>}
    </Screen>
  );
}
