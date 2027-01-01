import { router, Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { DataProvider, useData } from '../ui/data.tsx';
import '../ui/fonts';
import '../ui/look.ts';
import { LockGate, useSettled } from '../ui/lock.tsx';
import { useMonthEndReminder } from '../ui/reminder';
import { setupLinkWaiting } from '../ui/setup-link.ts';
import { useColors, useDark, useNavTheme } from '../ui/theme.ts';

export default function RootLayout() {
  return (
    <GestureHandlerRootView>
    <ThemeProvider value={useNavTheme()}>
      <StatusBar style="auto" />
      <LockGate>
        <DataProvider>
          <Screens />
        </DataProvider>
      </LockGate>
    </ThemeProvider>
    </GestureHandlerRootView>
  );
}

function Screens() {
  const c = useColors();
  const dark = useDark();
  const { connection, snapshot, error } = useData();
  const ready = connection !== undefined;
  useSettled(connection === null || !!snapshot || !!error);
  // A pairing link opened while the app was locked had no screen to go to until now.
  useEffect(() => {
    if (ready && setupLinkWaiting()) router.navigate('/setup');
  }, [ready]);
  useMonthEndReminder();

  if (!ready) return <View style={{ flex: 1, backgroundColor: c.canvas }} />;
  // Said outright: left to itself iOS colours the clock for the iPhone's mode, not for one picked in Settings.
  return (
    <Stack screenOptions={{ headerShown: false, statusBarStyle: dark ? 'light' : 'dark' }}>
      <Stack.Protected guard={!!connection} redirectTo="setup">
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="import" options={{ presentation: 'modal', gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Screen name="setup" options={{ presentation: connection ? 'modal' : 'card' }} />
    </Stack>
  );
}
