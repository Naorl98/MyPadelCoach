// Shown instead of a part of the app that is switched off (config.features), e.g. when an old link leads there.
import { View } from 'react-native';
import { router } from 'expo-router';
import { useApp } from '../lib/app';
import { LOCAL } from '../lib/strings';
import { Btn, H1, Screen, Txt } from './kit';

export function Unavailable() {
  const { locale } = useApp();
  const s = LOCAL[locale].unavailable;
  return (
    <Screen tabs scroll={false}>
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 16 }} testID="unavailable">
        <H1 center>{s.title}</H1>
        <Txt center tone="muted">{s.body}</Txt>
        <Btn kind="primary" label={s.back} onPress={() => router.replace('/feed')} />
      </View>
    </Screen>
  );
}
