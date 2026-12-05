// Another member's profile: follow, message, their clips; block and report under "more".
import { useCallback, useState } from 'react';
import { Redirect, router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { ApiError, errorText, fill, useApp } from '../../../../lib/app';
import { Btn, Card, Chip, Field, IconBtn, Loading, Notice, Row, Screen, Small, Txt } from '../../../../ui/kit';
import { confirm } from '../../../../ui/market';
import { Counts, Details, ProfileHead, Tag } from '../../../../ui/profileParts';
import { UserPosts } from '../../../../ui/profilePosts';
import { ReelPlayer } from '../../../../ui/reel';
import { config } from '@/core/config';
import { profileApi, type PublicProfile } from '@/features/profile';
import { safetyApi, type ReportReason } from '@/features/safety';

const REASONS: ReportReason[] = ['abuse', 'privacy', 'spam', 'other'];

export default function UserPage() {
  const { username } = useLocalSearchParams<{ username: string }>();
  const { who, t, x } = useApp();
  const s = x.social;
  const [p, setP] = useState<PublicProfile | null>(null);
  const [err, setErr] = useState<{ text: string; gone: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const [menu, setMenu] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [reportNote, setReportNote] = useState('');
  const load = useCallback(async () => {
    try { setP(await profileApi.publicProfile(username)); setErr(null); } catch (e) {
      const gone = e instanceof ApiError && e.status === 404;
      if (gone) setP(null);
      setErr({ gone, text: gone ? x.profile.notFound : errorText(e, t, s.errors) });
    }
  }, [username, x, s, t]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));

  if (who.state === 'verified' && who.username === username) return <Redirect href="/me" />;
  if (!p) return <Screen tabs title={`@${username}`}>{err ? <><Notice tone="error">{err.text}</Notice>{!err.gone && <Btn label={t.retry} onPress={() => void load()} />}</> : <Loading label={t.loading} />}</Screen>;
  const name = p.displayName;
  const run = async (f: () => Promise<unknown>, done?: string) => {
    setBusy(true); setNote(null);
    try { await f(); if (done) setNote({ ok: true, text: done }); await load(); } catch (e) { setNote({ ok: false, text: errorText(e, t, s.errors) }); } finally { setBusy(false); }
  };
  const unfollow = async () => {
    const pending = p.following === 'pending';
    if (!(await confirm(fill(pending ? s.withdrawTitle : s.unfollowTitle, { name }), pending ? s.withdrawBody : s.unfollowBody, pending ? s.withdrawDo : s.unfollowDo, t.cancel))) return;
    await run(() => profileApi.follow(p.username, false));
  };
  const block = async () => {
    setMenu(false);
    if (p.blockedByMe) { if (await confirm(fill(s.unblockTitle, { name }), s.unblockBody, s.unblock, t.cancel)) await run(() => safetyApi.block(p.username, false)); return; }
    if (await confirm(fill(s.blockTitle, { name }), (s.blockBody as unknown as string[]).join('\n'), s.blockDo, t.cancel, true)) await run(() => safetyApi.block(p.username, true));
  };
  const report = async () => {
    if (!reason) { setNote({ ok: false, text: s.reportPick }); return; }
    setBusy(true); setNote(null);
    try { await safetyApi.report('user', p.username, reason, reportNote.trim()); setReporting(false); setReason(null); setReportNote(''); setNote({ ok: true, text: s.reported }); } catch (e) { setNote({ ok: false, text: errorText(e, t, s.errors) }); } finally { setBusy(false); }
  };
  const followBtn = p.following === 'active'
    ? <Btn label={s.followingNow} disabled={busy} style={{ flex: 1 }} testID="follow" onPress={() => void unfollow()} />
    : p.following === 'pending'
      ? <Btn label={s.requested} disabled={busy} style={{ flex: 1 }} testID="follow" onPress={() => void unfollow()} />
      : <Btn kind="primary" label={p.followsMe ? s.followBack : s.follow} busy={busy} style={{ flex: 1 }} testID="follow" onPress={() => void run(() => profileApi.follow(p.username, true))} />;

  return (
    <Screen tabs title={`@${p.username}`} onRefresh={() => void load()} refreshing={false}
      right={!p.isMe ? <IconBtn name="ellipsis-horizontal" label={s.more} onPress={() => setMenu((v) => !v)} /> : undefined}>
      <ProfileHead name={name} username={p.username} avatarUrl={p.avatarUrl}
        tags={<>{p.isPrivate && <Tag icon="lock-closed">{s.privateBadge}</Tag>}{!p.isMe && p.followsMe && <Tag>{s.followsYou}</Tag>}</>} />
      {config.features.reels && !!p.reel && <ReelPlayer id={String(p.reel.publishedAt ?? p.username)} videoUrl={p.reel.videoUrl} posterUrl={p.reel.posterUrl} duration={p.reel.duration} label={fill(x.reel.of, { name })} />}
      <Counts username={p.username} counts={p.counts} links={p.canSeePosts && !p.blockedByMe} />
      {p.isMe ? (
        <>
          <Small>{x.profile.publicNote}</Small>
          <Btn icon="create-outline" label={x.profile.edit} onPress={() => router.push('/me/edit')} />
        </>
      ) : (
        <>
          {p.blockedByMe ? <Notice tone="warn">{s.blockedByMe}</Notice> : (
            <Row>
              {followBtn}
              <Btn icon="chatbubble-outline" label={x.chat.message} testID="message" onPress={() => router.push({ pathname: '/chat/new', params: { to: p.username } })} />
            </Row>
          )}
          {menu && (
            <Card>
              <Btn kind={p.blockedByMe ? 'plain' : 'danger'} label={p.blockedByMe ? s.unblock : s.block} disabled={busy} testID="block" onPress={() => void block()} />
              <Btn label={s.report} disabled={busy} testID="report" onPress={() => { setMenu(false); setReporting(true); }} />
            </Card>
          )}
          {reporting && (
            <Card>
              <Txt weight="700">{fill(s.reportTitle, { name })}</Txt>
              <Small>{s.reportHint}</Small>
              <Row wrap>{REASONS.map((r) => <Chip key={r} label={s.reasons[r]} on={reason === r} onPress={() => setReason(r)} />)}</Row>
              <Field label={s.reportNote} value={reportNote} onChangeText={setReportNote} maxLength={300} multiline />
              <Row>
                <Btn kind="primary" label={s.reportSend} busy={busy} onPress={() => void report()} />
                <Btn label={t.cancel} disabled={busy} onPress={() => setReporting(false)} />
              </Row>
            </Card>
          )}
          {!!note && <Notice tone={note.ok ? 'good' : 'error'}>{note.text}</Notice>}
        </>
      )}
      {p.restricted ? <Notice>{s.restricted}</Notice> : <Details p={p} />}
      {p.canSeePosts && !p.blockedByMe && <UserPosts username={p.username} />}
    </Screen>
  );
}
