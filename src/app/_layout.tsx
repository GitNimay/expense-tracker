import { Stack, ThemeProvider } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { Platform, TurboModuleRegistry, View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { sameServer, type OldKey } from '../account.ts';
import { SERVER } from '../api.ts';
import { DataProvider, errorText, useData } from '../ui/data.tsx';
import '../ui/fonts';
import { Message } from '../ui/kit.tsx';
import '../ui/look.ts';
import { confirm, LockGate, tell, useSettled } from '../ui/lock.tsx';
import { PHONE } from '../ui/phone.ts';
import { useMonthEndReminder } from '../ui/reminder';
import { useSetupLink } from '../ui/setup-link.ts';
import { ROUTE_SHEET, Stage } from '../ui/system';
import { useColors, useDark, useNavTheme } from '../ui/theme.ts';

// Libraries start when they are first used (metro.config.cjs). On Android the root view below looks for the gesture library's
// native half as soon as it appears, before any gesture has asked for it, and the app would close.
if (Platform.OS === 'android') TurboModuleRegistry.get('RNGestureHandlerModule');

export default function RootLayout() {
  return (
    <GestureHandlerRootView>
    <ThemeProvider value={useNavTheme()}>
      <StatusBar style="auto" />
      <LockGate>
        <DataProvider>
          <Stage><Screens /></Stage>
        </DataProvider>
      </LockGate>
    </ThemeProvider>
    </GestureHandlerRootView>
  );
}

/** A pairing link carries the key of a history from before there were accounts. Nothing is replaced, moved or sent without a yes,
 *  and never to a server other than this build's own. Whoever has no such history never hears of links: one that is of no use is
 *  only mentioned while a history is being moved, when a new link was asked for. */
function usePairingLink() {
  const { stage, email, movable, keepOldKey, bringIn } = useData();
  const move = async (link: OldKey) => {
    try {
      const answer = await bringIn(link);
      if (answer === 'moved') tell('Your earlier history is here');
      else tell('Not moved', answer === 'taken' ? 'That history already belongs to another account.' : 'It can no longer be opened.');
    } catch (e) {
      confirm('Not moved yet', errorText(e), 'Try again', () => void move(link), false);
    }
  };
  useSetupLink((link) => {
    const keep = () => void keepOldKey(link).catch((e) => tell('Not moved yet', errorText(e)));
    const fits = !!link.token && sameServer(link.url, SERVER);
    if (stage === 'move') {
      if (fits) confirm('Use the key in this link?', `It replaces the one on this ${PHONE}. Nothing is deleted.`, 'Use it', keep);
      else tell('This link does not fit', 'It was not used. Open a new pairing link.');
    } else if (!fits) return;
    else if (stage === 'in') confirm('Bring in your earlier history?', `It will belong to ${email}.`, 'Bring it in', () => void move(link), false);
    else if (!movable) keep();
  }, !!stage);
}

function Screens() {
  const c = useColors();
  const dark = useDark();
  const { stage, unreadable, sync, snapshot, error } = useData();
  useSettled(unreadable || (stage === 'in' ? !!snapshot || !!error : !!stage));
  usePairingLink();
  useMonthEndReminder(stage ? stage === 'in' : undefined, snapshot);

  if (!stage) {
    return (
      <View style={{ flex: 1, backgroundColor: c.canvas, justifyContent: 'center' }}>
        {unreadable && <Message title="Could not open" action={{ title: 'Try again', onPress: () => void sync() }}>Your sign-in could not be read. Nothing is lost.</Message>}
      </View>
    );
  }
  const door = { out: 'sign-in', code: 'recovery-code', move: 'move-history', in: '(tabs)' }[stage];
  // Said outright: left to itself iOS colours the clock for the iPhone's mode, not for one picked in Settings.
  return (
    <Stack screenOptions={{ headerShown: false, statusBarStyle: dark ? 'light' : 'dark' }}>
      <Stack.Protected guard={stage === 'in'} redirectTo={door}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="import" options={{ ...ROUTE_SHEET, gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={stage === 'out'} redirectTo={door}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="create-account" />
        <Stack.Screen name="new-password" />
      </Stack.Protected>
      <Stack.Protected guard={stage === 'code'} redirectTo={door}><Stack.Screen name="recovery-code" /></Stack.Protected>
      <Stack.Protected guard={stage === 'move'} redirectTo={door}><Stack.Screen name="move-history" /></Stack.Protected>
      <Stack.Screen name="setup" />
    </Stack>
  );
}
