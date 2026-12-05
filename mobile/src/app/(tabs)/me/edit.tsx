// Edit my profile: the picture, the fields, which of them other members see, and my home courts.
import { useEffect, useState } from 'react';
import { Switch, View } from 'react-native';
import { router } from 'expo-router';
import { errorText, useApp } from '../../../lib/app';
import { pickPhoto, toJpeg } from '../../../lib/photo';
import { Avatar, Btn, C, Section, Chip, Field, H2, Notice, Row, Screen, Small, Txt, useDir } from '../../../ui/kit';
import { confirm } from '../../../ui/market';
import { LevelBadge } from '../../../ui/profileParts';
import { profileApi } from '@/features/profile';
import { venuesApi, type Court } from '@/features/venues';

function CourtPicker({ value, onChange }: { value: Court[]; onChange: (c: Court[]) => void }) {
  const { x } = useApp();
  const pr = x.profile;
  const [q, setQ] = useState('');
  const [found, setFound] = useState<Court[]>([]);
  const [suggesting, setSuggesting] = useState(false);
  const [name, setName] = useState('');
  useEffect(() => {
    let live = true;
    const id = setTimeout(() => { venuesApi.courts(q.trim()).then((r) => { if (live) setFound(r.courts.slice(0, 12)); }).catch(() => undefined); }, 250);
    return () => { live = false; clearTimeout(id); };
  }, [q]);
  const has = (c: Court) => value.some((v) => v.id === c.id);
  const toggle = (c: Court) => onChange(has(c) ? value.filter((v) => v.id !== c.id) : value.length < 8 ? [...value, c] : value);
  const suggest = async () => {
    if (name.trim().length < 2) return;
    const r = await venuesApi.suggestCourt(name.trim()).catch(() => null);
    if (r) { if (!has(r.court)) onChange([...value, r.court]); setName(''); setSuggesting(false); setQ(''); }
  };
  const list = [...value, ...found.filter((c) => !has(c))];
  return (
    <View style={{ gap: 10 }}>
      <Field label={pr.courtSearch} value={q} onChangeText={setQ} autoCorrect={false} returnKeyType="search" />
      <Row wrap>
        {list.map((c) => <Chip key={c.id} label={`${c.name}${c.city ? `, ${c.city}` : ''}${c.status === 'suggested' ? ` (${pr.courtPending})` : ''}`} on={has(c)} onPress={() => toggle(c)} />)}
      </Row>
      {suggesting ? (
        <>
          <Field label={pr.courtSuggestName} value={name} onChangeText={setName} maxLength={60} />
          <Btn small label={pr.courtSuggestSend} disabled={name.trim().length < 2} onPress={() => void suggest()} />
        </>
      ) : <Btn small kind="ghost" label={pr.courtSuggest} onPress={() => setSuggesting(true)} />}
    </View>
  );
}

export default function EditProfile() {
  const { who, refresh, t, x, locale } = useApp();
  const pr = x.profile, s = x.social;
  const { row } = useDir();
  const me = who.state === 'verified' ? who : null;
  const [f, setF] = useState({ displayName: me?.displayName ?? '', city: me?.city ?? '', age: me?.age ? String(me.age) : '', gender: me?.gender ?? '', hand: me?.hand ?? '', style: me?.style ?? '' });
  const [vis, setVis] = useState<Record<string, boolean>>(me?.visibility ?? {});
  const [courts, setCourts] = useState<Court[]>(me?.courts ?? []);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoErr, setPhotoErr] = useState<string | null>(null);
  if (!me) return null;
  const set = (k: keyof typeof f) => (v: string) => setF((o) => ({ ...o, [k]: v }));

  const eye = (k: string) => (
    <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
      <Small style={{ flex: 1 }}>{pr.visibleTo}</Small>
      <Switch value={!!vis[k]} onValueChange={(v) => setVis((o) => ({ ...o, [k]: v }))} trackColor={{ true: C.accent, false: C.line }} thumbColor={C.card} accessibilityLabel={pr.visibleTo} testID={`vis-${k}`} />
    </View>
  );
  const choice = (k: 'gender' | 'hand' | 'style', label: string, opts: Record<string, string>) => (
    <View style={{ gap: 8 }}>
      <Txt weight="600" size={14.5}>{label}</Txt>
      <Row wrap>
        <Chip label={pr.notSet} on={!f[k]} onPress={() => set(k)('')} />
        {Object.entries(opts).map(([v, l]) => <Chip key={v} label={l} on={f[k] === v} onPress={() => set(k)(v)} />)}
      </Row>
      {eye(k)}
    </View>
  );

  const photo = async (from: 'camera' | 'library') => {
    setPhotoErr(null);
    let picked;
    try { picked = await pickPhoto(from); } catch { setPhotoErr(locale === 'he' ? 'אין הרשאה למצלמה או לתמונות. אפשר לאשר אותה בהגדרות המכשיר.' : 'No access to the camera or photos. You can allow it in the device settings.'); return; }
    if (!picked) return;
    setPhotoBusy(true);
    try {
      let jpeg;
      try { jpeg = await toJpeg(picked, 512, true); } catch { setPhotoErr(s.photoErrors.unreadable); return; }
      await profileApi.uploadAvatar(jpeg.uri);
      await refresh();
    } catch (e) { setPhotoErr(errorText(e, t, s.photoErrors)); } finally { setPhotoBusy(false); }
  };
  const removePhoto = async () => {
    if (!(await confirm(s.removePhotoTitle, s.removePhotoBody, s.removePhoto, t.cancel, true))) return;
    setPhotoBusy(true); setPhotoErr(null);
    try { await profileApi.removeAvatar(); await refresh(); } catch (e) { setPhotoErr(errorText(e, t, s.photoErrors)); } finally { setPhotoBusy(false); }
  };
  const save = async () => {
    setBusy(true); setErr(null);
    try {
      await profileApi.saveProfile({ displayName: f.displayName.trim(), city: f.city.trim() || null, age: f.age ? Number(f.age) : null, gender: f.gender || null, hand: f.hand || null, style: f.style || null, visibility: vis, courtIds: courts.map((c) => c.id) });
      await refresh();
      router.back();
    } catch (e) { setErr(errorText(e, t)); } finally { setBusy(false); }
  };

  return (
    <Screen tabs title={pr.edit} footer={<Btn kind="primary" busy={busy} disabled={!f.displayName.trim()} label={pr.save} testID="save-profile" onPress={() => void save()} />}>
      <Section style={{ alignItems: 'center' }}>
        <Avatar url={me.avatarUrl} name={me.displayName} size={96} />
        <Row wrap style={{ justifyContent: 'center' }}>
          <Btn small icon="camera-outline" label={x.market.shoot} busy={photoBusy} testID="avatar-camera" onPress={() => void photo('camera')} />
          <Btn small icon="images-outline" label={me.avatarUrl ? s.changePhoto : s.addPhoto} disabled={photoBusy} testID="avatar-library" onPress={() => void photo('library')} />
          {!!me.avatarUrl && <Btn small kind="ghost" label={s.removePhoto} disabled={photoBusy} testID="avatar-remove" onPress={() => void removePhoto()} />}
        </Row>
        {photoBusy && <Small>{s.photoUploading}</Small>}
        {!!photoErr && <Notice tone="error">{photoErr}</Notice>}
      </Section>
      <Notice>{pr.visibilityHint}</Notice>
      <Section>
        <Field label={x.auth.displayName} value={f.displayName} onChangeText={set('displayName')} maxLength={40} />
        <Field label={pr.city} value={f.city} onChangeText={set('city')} maxLength={40} />
        {eye('city')}
        <Field label={`${pr.age} (${pr.optional})`} value={f.age} onChangeText={(v) => set('age')(v.replace(/\D/g, '').slice(0, 2))} keyboardType="number-pad" ltr />
        {eye('age')}
        {choice('gender', `${pr.gender} (${pr.optional})`, pr.genders)}
        {choice('hand', pr.hand, pr.hands)}
        {choice('style', pr.style, pr.styles)}
      </Section>
      <Section>
        <H2>{pr.courts}</H2>
        <CourtPicker value={courts} onChange={setCourts} />
        {eye('courts')}
      </Section>
      <Section>
        <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
          <Txt tone="muted" style={{ flex: 1 }}>{pr.level}</Txt>
          {me.level ? <LevelBadge level={me.level.level} /> : <Small>{pr.noLevel}</Small>}
        </View>
        {eye('level')}
        <View style={{ flexDirection: row, alignItems: 'center', gap: 10 }}>
          <Txt tone="muted" style={{ flex: 1 }}>{pr.videoCount}</Txt>
          <Txt>{me.videoCount}</Txt>
        </View>
        {eye('videoCount')}
      </Section>
      {!!err && <Notice tone="error">{err}</Notice>}
    </Screen>
  );
}
