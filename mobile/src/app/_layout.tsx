import { useEffect } from 'react';
import { View } from 'react-native';
import { SplashScreen, Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { AppProvider, useApp } from '../lib/app';
import { C, Btn, Txt } from '../ui/kit';
import { Emblem } from '../ui/brand';

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

function Routes() {
  const { who, refresh, t } = useApp();
  useEffect(() => { if (who.state !== 'loading') SplashScreen.hide(); }, [who.state]);
  if (who.state === 'loading') return <View style={{ flex: 1, backgroundColor: C.bg }} />;
  if (who.state === 'offline') {
    return (
      <View style={{ flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 18 }}>
        <Emblem size={96} />
        <Txt center>{t.errors.network}</Txt>
        <Btn label={t.retry} kind="primary" onPress={() => void refresh()} />
      </View>
    );
  }
  const member = who.state === 'verified';
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: C.bg }, animation: 'default' }}>
      <Stack.Protected guard={member}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="upload" options={{ presentation: 'transparentModal', animation: 'fade' }} />
      </Stack.Protected>
      <Stack.Protected guard={!member}>
        <Stack.Screen name="sign-in" />
      </Stack.Protected>
    </Stack>
  );
}

export default function Root() {
  return (
    <AppProvider>
      <StatusBar style="light" />
      <Routes />
    </AppProvider>
  );
}
