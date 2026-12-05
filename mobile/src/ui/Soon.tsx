// A screen that is not built natively yet. It says so plainly and points at the website, where the feature works.
import { Linking, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SERVER, useApp } from '../lib/app';
import { Btn, C, H2, Screen, Txt } from './kit';
import { TopBar } from './TopBar';

export function Soon({ title, root }: { title: string; root?: boolean }) {
  const { locale } = useApp();
  const he = locale === 'he';
  return (
    <View style={{ flex: 1, backgroundColor: C.bg }}>
      {root && <TopBar />}
      <Screen tabs title={root ? undefined : title}>
        <View style={{ alignItems: 'center', gap: 14, paddingVertical: 48 }}>
          <Ionicons name="construct-outline" size={44} color={C.accent} />
          <H2 center>{title}</H2>
          <Txt tone="muted" center>{he ? 'המסך הזה עדיין בבנייה בגרסת הבטא של האפליקציה. בינתיים הוא זמין באתר, עם אותו חשבון.' : 'This screen is still being built in the beta app. Meanwhile it works on the website, with the same account.'}</Txt>
          <Btn label={he ? 'פתיחה באתר' : 'Open the website'} icon="open-outline" onPress={() => void Linking.openURL(SERVER)} />
        </View>
      </Screen>
    </View>
  );
}
