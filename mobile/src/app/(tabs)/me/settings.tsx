// Settings: account, privacy, safety, language, help and the legal drafts, sign-out.
import { useState } from 'react';
import { Switch, View } from 'react-native';
import * as Linking from 'expo-linking';
import { router } from 'expo-router';
import type { LegalDoc } from '../../../../../web/src/client/api';
import { api, errorText, SERVER, useApp } from '../../../lib/app';
import { Btn, C, Chip, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { confirm } from '../../../ui/market';
import { Group, LinkRow } from '../../../ui/profileParts';

const DOCS: LegalDoc[] = ['terms', 'privacy', 'community', 'accessibility'];
const site = (hash: string) => void Linking.openURL(`${SERVER}/#/${hash}`).catch(() => undefined);

export default function Settings() {
  const { who, refresh, signOut, locale, setLocale, t, x } = useApp();
  const s = x.settings;
  const { row } = useDir();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  if (who.state !== 'verified') return null;
  const me = who;

  const privacy = async (isPrivate: boolean) => {
    if (!isPrivate && !(await confirm(s.publicTitle, `${s.publicBody} ${s.publicBodyRequests}`, s.publicDo, t.cancel))) return;
    setBusy(true); setErr(null);
    try { await api.setPrivacy(isPrivate); await refresh(); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };
  const out = async () => {
    if (!(await confirm(s.logoutTitle, s.logoutBody, s.logout, t.cancel, true))) return;
    setBusy(true);
    try { await signOut(); } finally { setBusy(false); }
  };

  return (
    <Screen tabs title={s.title}>
      {!!err && <Notice tone="error">{err}</Notice>}
      <Group title={s.account}>
        <LinkRow label={s.editProfile} onPress={() => router.push('/me/edit')} />
        <LinkRow label={s.emailPassword} testID="open-account" onPress={() => router.push('/me/account')} />
        <LinkRow label={s.sessions} testID="open-sessions" onPress={() => router.push('/me/sessions')} />
      </Group>
      <Group title={s.privacy}>
        <View style={{ paddingVertical: 10, gap: 4, borderBottomWidth: 1, borderBottomColor: C.line }}>
          <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
            <Txt style={{ flex: 1 }}>{s.privateProfile}</Txt>
            <Switch value={me.isPrivate} disabled={busy} onValueChange={(v) => void privacy(v)} trackColor={{ true: C.accent, false: C.line }} thumbColor={C.card} accessibilityLabel={s.privateProfile} testID="private-switch" />
          </View>
          <Small>{s.privateHint}</Small>
        </View>
        <LinkRow label={s.whoSees} onPress={() => router.push('/me/edit')} />
        <LinkRow label={s.requests} count={me.social.requests} testID="open-requests" onPress={() => router.push('/me/requests')} />
        {!!me.username && <LinkRow label={s.myFollowers} onPress={() => router.push({ pathname: '/me/list', params: { username: me.username as string, kind: 'followers' } })} />}
      </Group>
      <Group title={s.safety}>
        <LinkRow label={s.blocked} testID="open-blocked" onPress={() => router.push('/me/blocked')} />
      </Group>
      <Group title={s.prefs}>
        <View style={{ paddingVertical: 10, gap: 8 }}>
          <Txt>{s.language}</Txt>
          <Row>
            <View testID="lang-he"><Chip label="עברית" on={locale === 'he'} onPress={() => setLocale('he')} /></View>
            <View testID="lang-en"><Chip label="English" on={locale === 'en'} onPress={() => setLocale('en')} /></View>
          </Row>
          <Small>{s.notificationsNote}</Small>
        </View>
      </Group>
      <Group title={s.help}>
        <LinkRow external label={s.support} onPress={() => site('settings/support')} />
        {DOCS.map((d) => <LinkRow external key={d} label={s.legal[d]} testID={`legal-${d}`} onPress={() => site(`settings/legal/${d}`)} />)}
      </Group>
      <Small>{s.draftBanner}</Small>
      <Group title={s.danger}>
        <LinkRow external danger label={s.deleteAccount} testID="delete-on-site" onPress={() => site('settings/delete')} />
      </Group>
      <Btn kind="danger" icon="log-out-outline" busy={busy} label={s.logout} testID="sign-out" onPress={() => void out()} />
    </Screen>
  );
}
