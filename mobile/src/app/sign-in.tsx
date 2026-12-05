// Signed-out entry: sign in with an existing account, create one, or finish verifying the e-mail address with
// the six-digit code, or ask for a password-reset link. The same account, and the same rules, as the website.
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorText, fill, useApp } from '../lib/app';
import { Btn, Chip, Col, Field, H1, Notice, Row, Screen, Small, Txt } from '../ui/kit';
import { BrandName, Emblem } from '../ui/brand';
import { authApi } from '@/features/auth';

export default function SignIn() {
  const { who, setWho, signOut, t, x, locale, setLocale } = useApp();
  const insets = useSafeAreaInsets();
  const s = x.sign;
  const [mode, setMode] = useState<'login' | 'register' | 'recover'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('');
  const [gender, setGender] = useState<'female' | 'male' | ''>('');
  const [hand, setHand] = useState<'right' | 'left' | ''>('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [wait, setWait] = useState(0);

  const unverified = who.state === 'unverified' ? who : null;
  useEffect(() => { if (unverified) setWait(unverified.resendIn); }, [unverified?.resendIn]);
  useEffect(() => {
    if (wait <= 0) return;
    const id = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(id);
  }, [wait]);

  const run = async (f: () => Promise<void>, errors: Record<string, string> = s.errors) => {
    setBusy(true); setErr(null); setNote(null);
    try { await f(); } catch (e) { setErr(errorText(e, t, errors)); } finally { setBusy(false); }
  };
  const submit = () => run(async () => {
    if (mode === 'login') setWho(await authApi.login({ email: email.trim(), password, claim: false }));
    else setWho(await authApi.register({ email: email.trim(), password, fullName: fullName.trim(), age: Number(age), gender, hand }));
    setPassword('');
  });

  // the answer is the same whether or not the address has an account; the link in the mail opens the website
  const recover = () => run(async () => { await authApi.recover(email.trim()); setNote(x.auth.recoverSent); }, { ...s.errors, ...x.auth.errors });

  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: 8, paddingTop: insets.top + 28, paddingBottom: 8 }}>
        <Emblem size={112} />
        <BrandName size={34} center />
        <Small center>{s.tagline}</Small>
      </View>

      {unverified ? (
        <Col gap={14}>
          <H1>{s.codeTitle}</H1>
          <Txt tone="muted">{fill(s.codeSentTo, { email: unverified.email ?? '' })}</Txt>
          {!unverified.mailAvailable && <Notice tone="warn">{s.mailDown}</Notice>}
          <Field label={s.codeLabel} hint={s.codeHint} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))} keyboardType="number-pad" textContentType="oneTimeCode" autoComplete="one-time-code" maxLength={6} ltr autoFocus style={{ fontSize: 24, letterSpacing: 6, textAlign: 'center' }} />
          {!!err && <Notice tone="error">{err}</Notice>}
          {!!note && <Notice tone="good">{note}</Notice>}
          <Btn kind="primary" label={s.verify} busy={busy} disabled={code.length !== 6} onPress={() => run(async () => { setWho(await authApi.verifyCode(code)); })} />
          <Btn label={wait > 0 ? fill(s.resendIn, { n: wait }) : s.resend} disabled={wait > 0 || busy} onPress={() => run(async () => { setWho(await authApi.resendCode()); setNote(s.resent); })} />
          <Btn kind="ghost" label={s.signOut} onPress={() => void signOut()} />
        </Col>
      ) : mode === 'recover' ? (
        <Col gap={14}>
          <H1>{x.auth.recoverTitle}</H1>
          <Txt tone="muted">{x.auth.recoverHint}</Txt>
          <Field label={s.email} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" ltr onSubmitEditing={recover} />
          {!!err && <Notice tone="error">{err}</Notice>}
          {!!note && <Notice tone="good">{note}</Notice>}
          <Btn kind="primary" label={x.auth.recoverSend} busy={busy} disabled={!email.trim() || !!note} onPress={recover} />
          <Btn kind="ghost" label={s.toLogin} onPress={() => { setMode('login'); setErr(null); setNote(null); }} />
        </Col>
      ) : (
        <Col gap={14}>
          <H1>{mode === 'login' ? s.login : s.register}</H1>
          {mode === 'register' && <Field label={s.fullName} hint={s.fullNameHint} value={fullName} onChangeText={setFullName} autoComplete="name" textContentType="name" />}
          <Field label={s.email} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" ltr />
          <Field label={s.password} hint={mode === 'register' ? s.passwordHint : undefined} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete={mode === 'login' ? 'current-password' : 'new-password'} textContentType={mode === 'login' ? 'password' : 'newPassword'} ltr onSubmitEditing={mode === 'login' ? submit : undefined} />
          {mode === 'register' && (
            <>
              <Field label={s.age} value={age} onChangeText={(v) => setAge(v.replace(/\D/g, '').slice(0, 3))} keyboardType="number-pad" ltr />
              <Col gap={6}><Txt weight="600" size={15}>{s.gender}</Txt><Row><Chip label={s.female} on={gender === 'female'} onPress={() => setGender('female')} /><Chip label={s.male} on={gender === 'male'} onPress={() => setGender('male')} /></Row></Col>
              <Col gap={6}><Txt weight="600" size={15}>{s.hand}</Txt><Row><Chip label={s.right} on={hand === 'right'} onPress={() => setHand('right')} /><Chip label={s.left} on={hand === 'left'} onPress={() => setHand('left')} /></Row></Col>
              <Small>{s.privateNote}</Small>
            </>
          )}
          {!!err && <Notice tone="error">{err}</Notice>}
          <Btn kind="primary" label={mode === 'login' ? s.doLogin : s.doRegister} busy={busy} disabled={!email.trim() || !password || (mode === 'register' && (!fullName.trim() || !age || !gender || !hand))} onPress={submit} />
          {mode === 'login' && <Btn kind="ghost" label={s.forgot} onPress={() => { setMode('recover'); setErr(null); setNote(null); }} />}
          <Btn kind="ghost" label={mode === 'login' ? s.toRegister : s.toLogin} onPress={() => { setMode(mode === 'login' ? 'register' : 'login'); setErr(null); }} />
        </Col>
      )}

      <Row style={{ justifyContent: 'center', paddingTop: 8 }}>
        <Chip label="עברית" on={locale === 'he'} onPress={() => setLocale('he')} />
        <Chip label="English" on={locale === 'en'} onPress={() => setLocale('en')} />
      </Row>
    </Screen>
  );
}
