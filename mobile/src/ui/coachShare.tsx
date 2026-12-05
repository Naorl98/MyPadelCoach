// Owner side of private doubles sharing: create an invitation link for one partner, see who joined, revoke.
import { useCallback, useEffect, useState } from 'react';
import { Share, View } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { errorText, fill, useApp } from '../lib/app';
import { Btn, C, Card, H2, Notice, Row, Small, Txt, useDir } from './kit';
import { confirm } from './market';
import { Pill } from './coachParts';
import { coachApi, type ShareItem } from '@/features/coach';

export function SharePanel({ videoId }: { videoId: string }) {
  const { t, x } = useApp();
  const sh = x.share;
  const { row } = useDir();
  const [shares, setShares] = useState<ShareItem[]>([]);
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => coachApi.shares(videoId).then((r) => setShares(r.shares)).catch(() => undefined), [videoId]);
  useEffect(() => { void load(); }, [load]);

  const create = async () => {
    setErr(null); setBusy(true);
    try { const r = await coachApi.createShare(videoId); setLink(r.url); setCopied(false); await load(); } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };
  const copy = async () => { try { await Clipboard.setStringAsync(link ?? ''); setCopied(true); } catch { /* the link stays on screen to copy by hand */ } };
  const revoke = async (id: string) => {
    if (!(await confirm(sh.revoke, sh.revokeConfirm, sh.revoke, t.cancel, true))) return;
    await coachApi.revokeShare(videoId, id).catch(() => undefined);
    setLink(null);
    await load();
  };
  const joined = shares.filter((s) => s.accepted_at).length;
  return (
    <Card testID="share-panel">
      <Row>
        <H2 style={{ flex: 1 }}>{sh.title}</H2>
        {joined > 0 && <Pill tone="good" label={fill(sh.sharedWith, { n: joined })} />}
      </Row>
      <Small>{sh.body}</Small>
      {!link && <Btn testID="share-create" kind="primary" busy={busy} label={sh.create} onPress={() => void create()} />}
      {!!err && <Notice tone="error">{err}</Notice>}
      {!!link && (
        <View style={{ gap: 8 }}>
          <Notice>{sh.linkReady}</Notice>
          <Txt testID="share-link" ltr selectable size={13.5} style={{ backgroundColor: C.sunken, borderRadius: 10, padding: 10, textAlign: 'left' }}>{link}</Txt>
          <Row>
            <Btn kind="primary" style={{ flex: 1 }} icon="copy-outline" label={copied ? sh.copied : sh.copy} onPress={() => void copy()} />
            <Btn icon="share-outline" label={sh.shareNative} onPress={() => void Share.share({ message: link }).catch(() => undefined)} />
          </Row>
        </View>
      )}
      {shares.map((s) => (
        <View key={s.id} style={{ flexDirection: row, alignItems: 'center', gap: 8 }}>
          <Txt style={{ flex: 1 }}>{s.accepted_at ? fill(sh.joined, { name: s.partner || sh.someone }) : sh.waiting}</Txt>
          <Btn small kind="danger" label={sh.revoke} onPress={() => void revoke(s.id)} />
        </View>
      ))}
    </Card>
  );
}
