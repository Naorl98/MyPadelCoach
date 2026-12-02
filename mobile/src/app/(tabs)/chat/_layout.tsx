import { Stack } from 'expo-router';
import { C } from '../../../ui/kit';

export default function Layout() {
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg } }} />;
}
