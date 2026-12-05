import { Stack } from 'expo-router';
import { config } from '@/core/config';
import { C } from '../../../ui/kit';
import { Unavailable } from '../../../ui/Unavailable';

/** Video analysis. While it is switched off (config.features.coach), every address under /coach shows "not available". */
export default function Layout() {
  if (!config.features.coach) return <Unavailable />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />;
}
