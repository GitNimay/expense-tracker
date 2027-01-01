import * as LocalAuthentication from 'expo-local-authentication';
import { useEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Alert, AppState, Platform, StyleSheet, View } from 'react-native';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, Message } from './kit.tsx';
import { ICONS, useColors } from './theme.ts';

const RELOCK_MS = 60_000;
// Face ID does not exist in a browser. The web build is a development preview only.
const bypass = Platform.OS === 'web' && __DEV__;

/** Goes up at every lock. */
let sessions = 0;

/** Asks before something that cannot be taken back. An alert answered after the app re-locked does nothing. */
export function confirm(title: string, message: string, action: string, onYes: () => void, destructive = true) {
  const session = sessions;
  const yes = () => { if (session === sessions) onYes(); };
  if (Platform.OS === 'web') return void (window.confirm(`${title}\n\n${message}`) && yes()); // Alert does nothing on web
  Alert.alert(title, message, [
    { text: 'Cancel', style: 'cancel' },
    { text: action, style: destructive ? 'destructive' : 'default', onPress: yes },
  ]);
}

/** Mounts `children` only while unlocked: nothing behind the lock exists for a deep link to reach. */
export function LockGate({ children }: PropsWithChildren) {
  const [locked, setLocked] = useState(true);
  const [covered, setCovered] = useState(false);
  const leftAt = useRef<number | null>(null);

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background') leftAt.current ??= Date.now();
      if (state === 'active' && leftAt.current !== null) {
        const away = Date.now() - leftAt.current;
        leftAt.current = null;
        // A negative gap means the clock was moved back; treat it as too long.
        if (away < 0 || away >= RELOCK_MS) {
          sessions++;
          setLocked(true);
        }
      }
      setCovered(state !== 'active');
    });
    return () => sub.remove();
  }, []);

  if (locked) return <LockScreen onUnlock={() => setLocked(false)} />;
  return (
    <>
      {children}
      {covered && <Cover />}
    </>
  );
}

/** Sits above sheets and the keyboard, so the app switcher never shows an amount. */
function Cover() {
  const c = useColors();
  const view = (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.canvas, alignItems: 'center', justifyContent: 'center' }]}>
      <Icon name={ICONS.lock} color={c.text3} />
    </View>
  );
  return Platform.OS === 'ios' ? <FullWindowOverlay>{view}</FullWindowOverlay> : view;
}

function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const [state, setState] = useState<'asking' | 'idle' | 'failed' | 'no-passcode'>('asking');

  const unlock = async () => {
    setState('asking');
    if (bypass) return onUnlock();
    try {
      if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return setState('no-passcode');
      // The device passcode is offered by iOS when Face ID fails or is not set up.
      const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock your expenses' });
      if (result.success) return onUnlock();
      setState(result.error === 'passcode_not_set' ? 'no-passcode' : result.error.endsWith('_cancel') ? 'idle' : 'failed');
    } catch {
      setState('failed');
    }
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- asks for Face ID once, when the lock appears
    if (AppState.currentState === 'active') return void unlock();
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      sub.remove();
      void unlock();
    });
    return () => sub.remove();
  }, []);

  // Sits low, within reach of the thumb that is about to press the button.
  return (
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: c.canvas, paddingHorizontal: 16, paddingTop: insets.top, paddingBottom: insets.bottom + 16 }}>
      {state === 'asking' ? null : state === 'no-passcode' ? (
        <Message title="This iPhone has no passcode" action={{ title: 'Check again', onPress: unlock }}>Turn one on in Settings to open your expenses.</Message>
      ) : (
        <Message title="Locked" action={{ title: 'Unlock', onPress: unlock }}>{state === 'failed' ? 'That did not work. Try again.' : 'Use Face ID or your passcode.'}</Message>
      )}
    </View>
  );
}
