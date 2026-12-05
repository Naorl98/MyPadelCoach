// Start a direct conversation (the first message is sent as a request) or create a group.
import { useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { errorText, fill, useApp } from '../../../lib/app';
import { Btn, Section, Chip, Field, Notice, Row, Screen, Small } from '../../../ui/kit';
import { chatApi } from '@/features/chat';

export default function NewChat() {
  const params = useLocalSearchParams<{ to?: string }>();
  const { t, x } = useApp();
  const ch = x.chat;
  const [kind, setKind] = useState<'direct' | 'group'>('direct');
  const [username, setUsername] = useState(params.to ?? '');
  const [body, setBody] = useState('');
  const [title, setTitle] = useState('');
  const [members, setMembers] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const go = async () => {
    setBusy(true); setErr(null);
    try {
      if (kind === 'direct') {
        const r = await chatApi.chatDirect(username.trim().replace(/^@/, ''), body.trim() || undefined);
        router.replace(`/chat/${r.id}`);
      } else {
        const names = members.split(/[\s,]+/).map((s) => s.replace(/^@/, '')).filter(Boolean);
        const r = await chatApi.chatGroup(title.trim(), names);
        if (r.skipped.length) setErr(fill(ch.skipped, { names: r.skipped.join(', ') }));
        router.replace(`/chat/${r.id}`);
      }
    } catch (e) { setErr(errorText(e, t, ch.errors)); } finally { setBusy(false); }
  };
  return (
    <Screen tabs title={ch.newChat}>
      <Row><Chip label={ch.direct} on={kind === 'direct'} onPress={() => setKind('direct')} /><Chip label={ch.group} on={kind === 'group'} onPress={() => setKind('group')} /></Row>
      {kind === 'direct' ? (
        <Section>
          <Field label={ch.username} hint={ch.usernameHint} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} ltr />
          <Field label={ch.firstMessage} value={body} onChangeText={setBody} multiline maxLength={1000} />
          <Small>{ch.firstNote}</Small>
        </Section>
      ) : (
        <Section>
          <Field label={ch.groupName} value={title} onChangeText={setTitle} maxLength={60} />
          <Field label={ch.groupMembers} hint={ch.groupMembersHint} value={members} onChangeText={setMembers} autoCapitalize="none" autoCorrect={false} ltr />
        </Section>
      )}
      {!!err && <Notice tone="error">{err}</Notice>}
      <Btn kind="primary" busy={busy} label={kind === 'direct' ? ch.startDirect : ch.createGroup} disabled={kind === 'direct' ? !username.trim() || !body.trim() : !title.trim()} onPress={() => void go()} />
    </Screen>
  );
}
