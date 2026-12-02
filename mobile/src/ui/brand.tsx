// The Víbora mark and wordmark. The mark is the exported emblem (brand/emblem.svg); the name is always set as text.
import { View } from 'react-native';
import { Image } from 'expo-image';
import { BRAND } from '../lib/app';
import { C, Txt } from './kit';

export const Emblem = ({ size = 72 }: { size?: number }) => (
  <Image source={require('../../assets/emblem.png')} style={{ width: size, height: size }} contentFit="contain" accessibilityLabel={BRAND} />
);

export const Wordmark = ({ size = 22 }: { size?: number }) => (
  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
    <Emblem size={size * 1.5} />
    <Txt ltr size={size} weight="800" style={{ color: C.ink, letterSpacing: 0.3 }}>{BRAND}</Txt>
  </View>
);
