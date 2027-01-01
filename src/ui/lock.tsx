/* eslint-disable react-hooks/immutability -- shared values are made to be written */
import * as LocalAuthentication from 'expo-local-authentication';
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type PropsWithChildren } from 'react';
import { Alert, AppState, Modal, Platform, ScrollView, StyleSheet, View } from 'react-native';
import Animated, { Easing, ReduceMotion, useAnimatedReaction, useAnimatedStyle, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, withTiming, type SharedValue } from 'react-native-reanimated';
import { FullWindowOverlay } from 'react-native-screens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { Glow } from './glow';
import { soft } from './haptics.ts';
import { Button, EDGE, T, Tile } from './kit.tsx';
import { ICONS, useColors } from './theme.ts';

const RELOCK_MS = 60_000;
/** Android's file picker is an app of its own, so finding a statement there counts as being away. It may take longer, about as long as a
 *  phone left lying takes to lock itself; on the iPhone the picker is part of this app and does not lock it at all. */
const PICKING_MS = 5 * 60_000;
let picking = false;
export async function whilePicking<T>(pick: () => Promise<T>): Promise<T> {
  picking = true;
  return pick().finally(() => { picking = false; });
}
// Face ID does not exist in a browser. The web build is a development preview only.
const bypass = Platform.OS === 'web' && __DEV__;
// ?lock in the address plays the real sequence there; ?lock=failed, idle or no-passcode stops at that state first.
const rehearsal = bypass ? new URLSearchParams(window.location.search).get('lock') : null;

/** How long the light takes to leave after unlocking, and how long it may wait for the first screen to have its amounts. */
const OPEN_MS = 850, WAIT_MS = 600;
/** The part of the sweep in which the light gathers, before it sets off and uncovers the app. */
const LIFTS = 0.22;
const SYMBOL = 40;

/** Goes up at every lock. */
let sessions = 0;

/** Asks before something that cannot be taken back. An alert answered after the app re-locked does nothing. */
export function confirm(title: string, message: string, action: string, onYes: () => void, destructive = true, no = 'Cancel') {
  const session = sessions;
  const yes = () => { if (session === sessions) onYes(); };
  if (Platform.OS === 'web') return void (window.confirm(`${title}\n\n${message}`) && yes()); // Alert does nothing on web
  Alert.alert(title, message, [
    { text: no, style: 'cancel' },
    { text: action, style: destructive ? 'destructive' : 'default', onPress: yes },
  ], { cancelable: true }); // Android's Back answers no
}

/** Says something that needs no answer. */
export const tell = (title: string, message?: string) => (Platform.OS === 'web' ? window.alert([title, message].filter(Boolean).join('\n\n')) : Alert.alert(title, message));

const Hold = createContext<(busy: boolean) => void>(() => {});
/** Called behind the lock: keeps the light on for a moment longer, so that what it uncovers is a finished screen. */
export function useSettled(ready: boolean) {
  const hold = useContext(Hold);
  useLayoutEffect(() => {
    hold(!ready);
    return () => hold(false);
  }, [hold, ready]);
}

/** Mounts `children` only while unlocked: nothing behind the lock exists for a deep link to reach. */
export function LockGate({ children }: PropsWithChildren) {
  const c = useColors();
  const still = useReducedMotion();
  // unlocked: the app is there, still wholly behind the lock screen. opening: the light uncovers it.
  const [stage, setStage] = useState<'locked' | 'unlocked' | 'opening' | 'open'>('locked');
  const [app, setApp] = useState('active');
  const [busy, setBusy] = useState(false);
  const leftAt = useRef<number | null>(null);
  const mayStay = useRef(RELOCK_MS);
  const sweep = useSharedValue(0);
  const fade = useSharedValue(1); // all there is with Reduce Motion on
  const opened = () => setStage((s) => (s === 'opening' ? 'open' : s));

  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'background' && leftAt.current === null) {
        leftAt.current = Date.now();
        mayStay.current = picking ? PICKING_MS : RELOCK_MS; // now, because a picked file arrives before the app is active again
      }
      if (state === 'active' && leftAt.current !== null) {
        const away = Date.now() - leftAt.current;
        leftAt.current = null;
        // A negative gap means the clock was moved back; treat it as too long.
        if (away < 0 || away >= mayStay.current) {
          sessions++;
          setStage('locked');
        }
      }
      setApp(state);
    });
    return () => sub.remove();
  }, []);

  // Starts once Face ID has left the screen and the app behind has been laid out.
  useEffect(() => {
    if (stage !== 'unlocked' || app !== 'active') return;
    const timer = setTimeout(() => setStage('opening'), busy ? WAIT_MS : 32);
    return () => clearTimeout(timer);
  }, [stage, app, busy]);

  // Counted in frames that were drawn: a hitch while the app is built up delays the light instead of swallowing it.
  const { setActive } = useFrameCallback(({ timeSincePreviousFrame }) => {
    sweep.value = Math.min(1, sweep.value + Math.min(timeSincePreviousFrame ?? 16, 34) / OPEN_MS);
    if (sweep.value === 1) scheduleOnRN(opened);
  }, false);
  useAnimatedReaction(() => sweep.value > LIFTS, (lifts, before) => { if (lifts && before === false) scheduleOnRN(soft); });
  useEffect(() => {
    setActive(stage === 'opening' && !still);
    if (stage === 'locked' || stage === 'unlocked') {
      sweep.value = 0;
      fade.value = 1;
    } else if (stage === 'opening' && still) {
      fade.value = withTiming(0, { duration: 300, reduceMotion: ReduceMotion.Never }, (finished) => { if (finished) scheduleOnRN(opened); });
      soft();
    }
  }, [stage, still, sweep, fade, setActive]);

  const shown = useDerivedValue(() => (still ? fade.value : Math.max(0, 1 - sweep.value / LIFTS)));
  // Touches reach the app as soon as most of it can be seen.
  const layer = useAnimatedStyle(() => ({ pointerEvents: sweep.value > 0.5 ? 'none' : 'auto' }));
  const away = app !== 'active';
  return (
    <View style={{ flex: 1, backgroundColor: c.canvas }}>
      {/* Never scaled or moved: iOS would measure the space under the clock in the wrong place, and lists would start too high. */}
      {stage !== 'locked' && <Hold value={setBusy}><View style={{ flex: 1 }}>{children}</View></Hold>}
      {stage !== 'open' && (
        <Animated.View style={[StyleSheet.absoluteFill, layer]}>
          <LockScreen locked={stage === 'locked'} shown={shown} sweep={sweep} onUnlock={() => setStage((s) => (s !== 'locked' ? s : bypass && rehearsal === null ? 'open' : 'unlocked'))} />
        </Animated.View>
      )}
      {/* Face ID itself makes the app inactive. Until the light sets off the lock screen still covers everything. */}
      {stage !== 'locked' && away && (stage !== 'unlocked' || app === 'background') && <Cover />}
    </View>
  );
}

/** Sits above sheets and the keyboard, so the app switcher never shows an amount. Android keeps the app out of its switcher by itself
 *  (PdfTextPackage.kt) and draws nothing while it is away: there this is what the first picture on the way back shows. */
function Cover() {
  const c = useColors();
  const view = (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: c.canvas, alignItems: 'center', justifyContent: 'center' }]}>
      <Tile icon={ICONS.lock} size={SYMBOL} />
    </View>
  );
  if (Platform.OS === 'android') return <Modal animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={() => {}}>{view}</Modal>;
  return Platform.OS === 'ios' ? <FullWindowOverlay>{view}</FullWindowOverlay> : view;
}

function LockScreen({ locked, shown, sweep, onUnlock }: { locked: boolean; shown: SharedValue<number>; sweep: SharedValue<number>; onUnlock: () => void }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const still = useReducedMotion();
  const [state, setState] = useState<'asking' | 'idle' | 'failed' | 'no-passcode'>('asking');
  const level = useSharedValue(0);
  useEffect(() => { level.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }); }, [level]);

  const unlock = async () => {
    setState('asking');
    if (bypass) return rehearsal === null ? onUnlock() : void setTimeout(onUnlock, 2400);
    try {
      if ((await LocalAuthentication.getEnrolledLevelAsync()) === LocalAuthentication.SecurityLevel.NONE) return setState('no-passcode');
      // The device passcode is offered by iOS when Face ID fails or is not set up.
      // So does Android, which also knows faces that a photo can fool: those are refused where it can ask for a passcode as well (Android 11).
      const biometricsSecurityLevel = Platform.OS === 'android' && Platform.Version < 30 ? 'weak' : 'strong';
      const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Unlock your expenses', biometricsSecurityLevel });
      if (result.success) return onUnlock();
      setState(result.error === 'passcode_not_set' || result.error === 'not_enrolled' ? 'no-passcode' : result.error.endsWith('_cancel') ? 'idle' : 'failed');
    } catch {
      setState('failed');
    }
  };

  useEffect(() => {
    if (!locked) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- development only
    if (rehearsal === 'failed' || rehearsal === 'idle' || rehearsal === 'no-passcode') return setState(rehearsal);
    if (AppState.currentState === 'active') return void unlock();
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      sub.remove();
      void unlock();
    });
    return () => sub.remove();
  }, [locked]); // eslint-disable-line react-hooks/exhaustive-deps -- asks for Face ID once, at every lock

  const words = {
    asking: null,
    idle: { text: null, button: 'Unlock' },
    failed: { text: 'That did not work. Try again.', button: 'Unlock' },
    'no-passcode': { text: `${Platform.OS === 'android' ? 'Set a screen lock' : 'Turn on a passcode'} in Settings to open your expenses.`, button: 'Check again' },
  }[state];
  const page = useAnimatedStyle(() => ({ opacity: shown.value }));
  const symbol = useAnimatedStyle(() => ({ transform: [{ scale: still ? 1 : 0.8 + 0.2 * shown.value }] }));
  const light = useAnimatedStyle(() => ({ opacity: still ? shown.value : 1 }));
  // The lock stays where the cover has it; the button is within reach of the thumb. Equal space above and below keeps it there.
  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: c.canvas }, page]} />
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, light]}><Glow veil level={level} sweep={sweep} /></Animated.View>
      <Animated.View style={[StyleSheet.absoluteFill, page]} accessibilityElementsHidden={!locked}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: EDGE, paddingTop: insets.top, paddingBottom: insets.bottom + 24 }}>
          <View style={{ flex: 1 }} />
          <Animated.View accessible accessibilityRole="image" accessibilityLabel="Locked" style={[{ alignItems: 'center' }, symbol]}><Tile icon={ICONS.lock} size={SYMBOL} /></Animated.View>
          <View style={{ flex: 1, justifyContent: 'space-between', gap: 32, paddingTop: 18 }} accessibilityLiveRegion="polite">
            {words && (
              <>
                <View style={{ alignItems: 'center' }}>{words.text && <T v="body" color={c.text2} style={{ textAlign: 'center' }}>{words.text}</T>}</View>
                <Button kind="main" title={words.button} onPress={unlock} />
              </>
            )}
          </View>
        </ScrollView>
      </Animated.View>
    </>
  );
}
