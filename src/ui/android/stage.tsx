// Everything that is drawn over the app: sheets and dialogs. They are in the app's own window, so the lock covers them too.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PropsWithChildren, type ReactNode } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import Animated, { interpolate, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { GestureDetector, useManualGesture } from 'react-native-gesture-handler';
import { useSafeAreaFrame, useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useColors, useDark } from '../theme.ts';
import { SheetDrag } from './scroll.tsx';

/** `gone`: it is on its way out, showing what it last showed. */
type Layer = { id: number; gone?: boolean; draw: (gone: boolean, left: () => void) => ReactNode; onBack: () => void };
let layers: Layer[] = [];
let count = 0;
const watchers = new Set<() => void>();
const set = (to: Layer[]) => { layers = to; watchers.forEach((tell) => tell()); };
export const newLayer = () => ++count;
export const putLayer = (layer: Layer) => set(layers.some((l) => l.id === layer.id) ? layers.map((l) => (l.id === layer.id ? { ...layer, gone: l.gone } : l)) : [...layers, layer]);
export const leaveLayer = (id: number) => set(layers.map((l) => (l.id === id ? { ...l, gone: true } : l)));
const drop = (id: number) => set(layers.filter((l) => l.id !== id));

export function Stage({ children }: PropsWithChildren) {
  const shown = useSyncExternalStore((tell) => { watchers.add(tell); return () => watchers.delete(tell); }, () => layers);
  const covered = shown.some((l) => !l.gone);
  useEffect(() => () => { layers = []; }, []); // locked: nothing waits behind it
  useEffect(() => {
    if (!covered) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => { layers.findLast((l) => !l.gone)?.onBack(); return true; });
    return () => sub.remove();
  }, [covered]);
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1 }} importantForAccessibility={covered ? 'no-hide-descendants' : 'auto'}>{children}</View>
      {shown.map(({ id, gone = false, draw }) => <View key={id} style={StyleSheet.absoluteFill} pointerEvents={gone ? 'none' : 'auto'} accessibilityViewIsModal>{draw(gone, () => drop(id))}</View>)}
    </View>
  );
}

const MOVE = { duration: 480, dampingRatio: 1 };
const HEAD = 76; // as high as SheetHeader: where a sheet can be taken hold of
type SheetProps = PropsWithChildren<{ onClose: () => void; locked?: boolean }>;

export function Sheet({ onClose, locked = false, children }: SheetProps) {
  const [id] = useState(newLayer);
  useLayoutEffect(() => putLayer({ id, onBack: onClose, draw: (gone, left) => <Card {...{ gone, left, onClose, locked }}>{children}</Card> }));
  useLayoutEffect(() => () => leaveLayer(id), [id]);
  return null;
}
export const ROUTE_SHEET = { presentation: 'transparentModal', animation: 'none', contentStyle: { backgroundColor: 'transparent' } } as const;
export const RouteSheet = ({ onClose = () => {}, ...rest }: Partial<SheetProps>) => <Sheet onClose={onClose} {...rest} />;
export const useSheetTop = () => useSafeAreaInsets().top;

function Card({ gone, left, onClose, locked, children }: SheetProps & { gone: boolean; left: () => void }) {
  const c = useColors();
  const dark = useDark();
  const top = useSheetTop();
  const { height } = useSafeAreaFrame();
  const y = useSharedValue(height);
  const held = useSharedValue(0);
  const speed = useSharedValue({ at: 0, v: 0 });
  const finger = useSharedValue(-1);
  const shut = useRef(onClose), stays = useSharedValue(locked);
  useEffect(() => { shut.current = onClose; stays.value = locked; });
  useEffect(() => { y.value = withSpring(gone ? height : 0, MOVE, (done) => { if (done && gone) scheduleOnRN(left); }); }, [gone, height, y]); // eslint-disable-line react-hooks/exhaustive-deps

  const [drag] = useState(() => { const close = () => shut.current(); return {
    held,
    by: (dy: number) => {
      'worklet';
      const now = performance.now();
      speed.value = { at: now, v: dy / Math.max(4, now - speed.value.at) };
      held.value = Math.max(0, held.value + dy);
      y.value = stays.value ? (1 - 1 / ((held.value * 0.55) / 90 + 1)) * 90 : held.value;
    },
    end: () => {
      'worklet';
      const away = !stays.value && (speed.value.v > 0.5 || (speed.value.v > -0.1 && held.value > height * 0.3));
      held.value = 0;
      if (away) scheduleOnRN(close);
      else y.value = withSpring(0, MOVE);
    },
  }; });
  const letGo = () => { 'worklet'; if (finger.value < 0) return; finger.value = -1; if (held.value) drag.end(); };
  const head = useManualGesture({
    onTouchesDown: (e) => { 'worklet'; finger.value = e.allTouches[0].absoluteY; },
    onTouchesMove: (e) => { 'worklet'; if (finger.value < 0) return; const to = e.allTouches[0].absoluteY; if (held.value || to - finger.value > 6) { drag.by(to - finger.value); finger.value = to; } },
    onTouchesUp: letGo, onTouchesCancel: letGo, onFinalize: letGo,
  });

  const dim = useAnimatedStyle(() => ({ opacity: interpolate(y.value, [0, height], [1, 0]) }));
  const card = useAnimatedStyle(() => ({ transform: [{ translateY: y.value }] }));
  return (
    <>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: dark ? 'rgba(0, 0, 0, 0.48)' : 'rgba(0, 0, 0, 0.2)' }, dim]} />
      <Animated.View style={[StyleSheet.absoluteFill, { top, borderTopLeftRadius: 38, borderTopRightRadius: 38, overflow: 'hidden', backgroundColor: c.canvas }, card]}>
        <SheetDrag value={drag}>{children}</SheetDrag>
        <GestureDetector gesture={head}><View style={{ position: 'absolute', top: 0, left: 0, right: 72, height: HEAD }} /></GestureDetector>
      </Animated.View>
    </>
  );
}
