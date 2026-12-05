// Sign-in details: the address I sign in with, and changing the password. Changing the address is done on the website.
import { useState } from 'react';
import * as Linking from 'expo-linking';
import { errorText, SERVER, useApp } from '../../../lib/app';
import { Btn, Section, Field, Notice, Screen, Small, Txt } from '../../../ui/kit';
import { authApi } from '@/features/auth';

export default function Account() {
  const { who, t, x } = useApp();
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  if (who.state !== 'verified') return null;
  const change = async () => {
    setBusy(true); setMsg(null);
    try { await authApi.changePassword(cur, next); setCur(''); setNext(''); setMsg({ ok: true, text: x.auth.passwordChanged }); } catch (e) { setMsg({ ok: false, text: errorText(e, t, { ...x.auth.errors, ...x.sign.errors }) }); } finally { setBusy(false); }
  };
  return (
    <Screen tabs title={x.settings.emailPassword}>
      <Section>
        <Small>{x.sign.loginEmail}</Small>
        <Txt weight="700" ltr selectable>{who.email ?? ''}</Txt>
        <Btn small icon="open-outline" label={x.sign.changeEmailDo} onPress={() => void Linking.openURL(`${SERVER}/#/settings/account`).catch(() => undefined)} />
      </Section>
      <Section>
        <Field label={x.auth.currentPassword} value={cur} onChangeText={setCur} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="current-password" textContentType="password" ltr />
        <Field label={x.auth.newPassword} hint={x.sign.passwordHint} value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" autoCorrect={false} autoComplete="new-password" textContentType="newPassword" ltr />
        <Btn kind="primary" busy={busy} disabled={!cur || next.length < 8} label={x.auth.changePassword} testID="change-password" onPress={() => void change()} />
      </Section>
      {!!msg && <Notice tone={msg.ok ? 'good' : 'error'}>{msg.text}</Notice>}
    </Screen>
  );
}
