// The configuration of this build. Expo replaces each `process.env.EXPO_PUBLIC_…` below with its value when
// the bundle is made: from eas.json (`env` of the build profile) or, for `npx expo start`, from mobile/.env.
// Each variable has to be written out in full here for that replacement to happen.
import { Platform } from 'react-native';
import { resolveConfig } from './config';

export type { AppConfig, AppEnvironment, Features } from './config';

export const config = resolveConfig({
  apiUrl: process.env.EXPO_PUBLIC_API_URL,
  websiteUrl: process.env.EXPO_PUBLIC_WEBSITE_URL,
  environment: process.env.EXPO_PUBLIC_APP_ENV,
  featureCoach: process.env.EXPO_PUBLIC_FEATURE_COACH,
  featureReels: process.env.EXPO_PUBLIC_FEATURE_REELS,
  dev: typeof __DEV__ !== 'undefined' && __DEV__,
  web: Platform.OS === 'web',
});
