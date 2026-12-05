// Partner side of private doubles sharing: paste the invitation link you were sent, see who invited you, join.
import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { errorText, fill, useApp } from '../../../lib/app';
import { Btn, Section, Field, Notice, Screen, Txt } from '../../../ui/kit';
import { coachApi } from '@/features/coach';

type Invite = Awaited<ReturnType<typeof coachApi.invite>>;
/** The token of an invitation, from a whole link (…/#/join/<token>) or from the token alone. */
const tokenOf = (s: string) => (/join\/([A-Za-z0-9_-]{8,})/.exec(s)?.[1] ?? (/^[A-Za-z0-9_-]{8,}$/.test(s.trim()) ? s.trim() : null));

export default function Join() {
  const p = useLocalSearchParams<{ token?: string }>();
  const { t, x, locale } = useApp();
  const sh = x.share;
  const [text, setText] = useState(p.token ?? '');
  const [inv, setInv] = useState<Invite | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const token = tokenOf(text);

  const look = async (tok: string) => {
    setBusy(true); setErr(null); setInv(null);
    try { setInv(await coachApi.invite(tok)); } catch (e) { setErr(errorText(e, t, sh.joinErrors)); } finally { setBusy(false); }
  };
  useEffect(() => { if (p.token) void look(p.token); }, [p.token]);
  const paste = async () => { try { const s = await Clipboard.getStringAsync(); if (s) { setText(s); const tok = tokenOf(s); if (tok) void look(tok); } } catch { /* typing the link works too */ } };
  const join = async () => {
    if (!token) return;
    setBusy(true); setErr(null);
    try { const r = await coachApi.acceptInvite(token); router.replace(`/coach/${r.videoId}`); } catch (e) { setErr(errorText(e, t, sh.joinErrors)); } finally { setBusy(false); }
  };
  const label = locale === 'he' ? 'קישור ההזמנה' : 'Invitation link';
  return (
    <Screen tabs title={sh.joinTitle}>
      <Section>
        <Field testID="join-link" label={label} value={text} onChangeText={(s) => { setText(s); setInv(null); }} autoCapitalize="none" autoCorrect={false} ltr />
        <Btn icon="clipboard-outline" label={locale === 'he' ? 'הדבקה' : 'Paste'} onPress={() => void paste()} />
        {!inv && <Btn kind="primary" busy={busy} disabled={!token} label={t.continue} onPress={() => token && void look(token)} />}
      </Section>
      {!!err && <Notice tone="error">{err}</Notice>}
      {!!inv && (
        <Section>
          {inv.own ? <Txt>{sh.joinOwn}</Txt> : <Txt>{fill(sh.joinBody, { name: inv.ownerName ?? sh.someone })}</Txt>}
          {inv.acceptedVideoId
            ? <Btn kind="primary" label={sh.joinOpen} onPress={() => router.replace(`/coach/${inv.acceptedVideoId}`)} />
            : !inv.own && <Btn testID="join-accept" kind="primary" busy={busy} label={sh.joinDo} onPress={() => void join()} />}
        </Section>
      )}
    </Screen>
  );
}
