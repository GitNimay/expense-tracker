/* eslint-disable react-hooks/immutability -- shared values are made to be written */
// How a list moves on the iPhone: pulled past its end it follows the finger less and less and springs back, a fling that
// reaches the end carries a little beyond it, and pulling down from the top loads again.
import { useScrollToTop } from 'expo-router';
import { cloneElement, createContext, useContext, useEffect, useRef, useState, type ComponentProps, type ComponentRef, type ReactElement, type Ref, type RefObject } from 'react';
import { FlatList, ScrollView, View, type FlatListProps, type LayoutChangeEvent, type RefreshControlProps, type ScrollViewProps } from 'react-native';
import { GestureDetector, useManualGesture, useNativeGesture, useSimultaneousGestures } from 'react-native-gesture-handler';
import Animated, { makeMutable, measure, scrollTo, useAnimatedRef, useAnimatedStyle, useEvent, useSharedValue, withSpring, type SharedValue } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';
import { useColors } from '../theme.ts';
import { Spinner } from './controls.tsx';

/** 1 while the tab bar is small, because the list in view was last moved on. */
export const tucked = makeMutable(0);
export const tuck = (to: 0 | 1) => { 'worklet'; tucked.value = withSpring(to, { duration: 420, dampingRatio: 0.88 }); };

/** The sheet a list lies in: pulled down from its top, the list takes the sheet along. */
export type Drag = { by: (dy: number) => void; end: () => void; held: SharedValue<number> };
export const SheetDrag = createContext<Drag | null>(null);

const BACK = { mass: 1, stiffness: 120, damping: 22 };
const SLOP = 8, LOAD_AT = 96, LOADING = 60;
/** iOS's own curve: the further, the harder. */
const give = (x: number, size: number) => { 'worklet'; return Math.sign(x) * (1 - 1 / ((Math.abs(x) * 0.55) / size + 1)) * size; };
const ungive = (x: number, size: number) => { 'worklet'; const part = Math.min(0.9, Math.abs(x) / size); return (Math.sign(x) * (part / (1 - part)) * size) / 0.55; };

type Instance = ComponentRef<typeof ScrollView>;
type Listed = ReactElement<{ ref?: Ref<unknown>; onLayout?: (e: LayoutChangeEvent) => void; overScrollMode?: string; children: ReactElement<{ onLayout?: (e: LayoutChangeEvent) => void }> }>;
type Worklet = { workletEventHandler: { registerForEvents(tag: number): void; unregisterFromEvents(tag: number): void } };
const both = <E,>(a: ((e: E) => void) | undefined, b: (e: E) => void) => (e: E) => { a?.(e); b(e); };

/** Goes where a RefreshControl goes. React Native hands it the list to wrap. */
export function Refresh({ refreshing = false, onRefresh, style, children }: Partial<RefreshControlProps>) {
  const list = children as unknown as Listed;
  const insets = useSafeAreaInsets();
  const c = useColors();
  const card = useContext(SheetDrag);
  const frame = useAnimatedRef<ComponentRef<typeof View>>();
  const host = useAnimatedRef<Instance>();
  const at = useSharedValue(0), high = useSharedValue(1), tall = useSharedValue(0);
  const when = useSharedValue(0), travel = useSharedValue(0);
  const finger = useSharedValue({ on: false, x: 0, y: 0, way: 0 }); // way: 0 not known yet, 1 along the list, -1 across it
  const raw = useSharedValue(0), over = useSharedValue(0), armed = useSharedValue(false), top = useSharedValue(0);
  const inSheet = !!card, loads = !!onRefresh;
  const load = () => onRefresh?.();

  const scrolled = useEvent<{ contentOffset: { y: number } }>((e) => {
    'worklet';
    const y = e.contentOffset.y, now = performance.now(), last = at.value;
    const speed = (y - last) / Math.max(4, now - when.value); // points a millisecond
    const end = Math.max(0, tall.value - high.value);
    at.value = y;
    when.value = now;
    if (!finger.value.on && over.value === 0 && Math.abs(speed) > 0.25 && ((y <= 0.5 && last > 0.5) || (y >= end - 0.5 && last < end - 0.5))) over.value = withSpring(0, { ...BACK, velocity: -Math.max(-5, Math.min(5, speed)) * 1000 });
    if (inSheet || raw.value !== 0) return;
    travel.value = travel.value * (y - last) < 0 ? y - last : travel.value + y - last;
    if (y <= 2 || travel.value < -30) { if (tucked.value > 0) tuck(0); } else if (travel.value > 30 && y < end - 1 && tucked.value < 1) tuck(1);
  }, ['onScroll', 'onScrollBeginDrag', 'onScrollEndDrag', 'onMomentumScrollBegin', 'onMomentumScrollEnd']) as unknown as Worklet;
  useEffect(() => host.observe((tag) => {
    if (!tag) return;
    scrolled.workletEventHandler.registerForEvents(tag);
    return () => scrolled.workletEventHandler.unregisterFromEvents(tag);
  }), [host, scrolled]);

  useEffect(() => {
    if (refreshing || !armed.value) return;
    armed.value = false;
    if (!finger.value.on) over.value = withSpring(0, BACK);
  }, [refreshing, armed, finger, over]);

  const letGo = () => {
    'worklet';
    if (!finger.value.on) return;
    finger.value = { ...finger.value, on: false };
    if (card?.held.value) card.end();
    if (raw.value === 0 && over.value === 0) return;
    raw.value = 0;
    over.value = withSpring(armed.value ? LOADING : 0, BACK);
  };
  const hand = useManualGesture({
    onTouchesDown: (e) => {
      'worklet';
      const { absoluteX: x, absoluteY: y } = e.allTouches[0];
      if (loads) top.value = measure(frame)?.pageY ?? 0;
      raw.value = Math.abs(over.value) > 1 && !armed.value ? ungive(over.value, high.value) : 0;
      if (raw.value) over.value = give(raw.value, high.value);
      finger.value = { on: true, x, y, way: raw.value ? 1 : 0 };
    },
    onTouchesMove: (e) => {
      'worklet';
      const { absoluteX: x, absoluteY: y } = e.allTouches[0];
      const was = finger.value;
      if (!was.on || was.way < 0) return;
      if (was.way === 0) {
        const [across, along] = [Math.abs(x - was.x), Math.abs(y - was.y)];
        if (Math.max(across, along) < SLOP) return;
        finger.value = { on: true, x, y, way: along > across ? 1 : -1 };
        return;
      }
      finger.value = { on: true, x, y, way: 1 };
      const dy = y - was.y;
      const end = Math.max(0, tall.value - high.value);
      if (card && raw.value === 0 && (card.held.value || (at.value <= 0.5 && dy > 0))) {
        card.by(dy);
        scrollTo(host, 0, 0, false);
        return;
      }
      if (raw.value === 0 && !((at.value <= 0.5 && dy > 0) || (at.value >= end - 0.5 && dy < 0))) return;
      const side = raw.value || dy, next = raw.value + dy;
      raw.value = next * side > 0 ? next : 0;
      over.value = give(raw.value, high.value) + (armed.value && raw.value > 0 ? LOADING : 0);
      scrollTo(host, 0, side > 0 ? 0 : end, false); // the list would otherwise move on under the finger that brings it back
      if (loads && !armed.value && over.value > LOAD_AT) { armed.value = true; scheduleOnRN(load); }
    },
    onTouchesUp: letGo, onTouchesCancel: letGo, onFinalize: letGo,
  });
  const gesture = useSimultaneousGestures(useNativeGesture({ disallowInterruption: false, shouldCancelWhenOutside: false }), hand);

  const moved = useAnimatedStyle(() => ({ transform: [{ translateY: over.value }] }));
  const spin = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, over.value - 12) / (armed.value ? 24 : LOAD_AT - 12)), transform: [{ translateY: (top.value < 1 ? insets.top : 0) + Math.min(over.value, LOADING) / 2 - 10 }] }));
  const [inner] = useState(() => ({ current: null as unknown }));
  const wasRef = list.props.ref;
  const content = list.props.children;
  return (
    <View ref={frame} style={[style, { overflow: 'hidden' }]}>
      {loads && <Animated.View style={[{ position: 'absolute', top: 0, left: 0, right: 0, alignItems: 'center' }, spin]}><Spinner size="small" still={!refreshing} color={c.text3} /></Animated.View>}
      <Animated.View style={[{ flex: 1 }, moved]}>
        <GestureDetector gesture={gesture}>
          {cloneElement(list, {
            overScrollMode: 'never', onLayout: both(list.props.onLayout, (e) => { high.value = e.nativeEvent.layout.height; }),
            ref: useBoth(wasRef, (view: unknown) => { inner.current = view; host(view as Instance | null); }),
            children: cloneElement(content, { onLayout: both(content.props.onLayout, (e) => { tall.value = e.nativeEvent.layout.height; }) }),
          })}
        </GestureDetector>
      </Animated.View>
      {loads && <ToTop list={inner as RefObject<Instance | null>} />}
    </View>
  );
}
/** One ref for two, the same from render to render. */
function useBoth(first: Ref<unknown> | undefined, second: (view: unknown) => void) {
  const now = useRef({ first, second });
  useEffect(() => { now.current = { first, second }; });
  const [ref] = useState(() => (view: unknown) => {
    const { first: a, second: b } = now.current;
    if (typeof a === 'function') a(view);
    else if (a) a.current = view;
    b(view);
  });
  return ref;
}
/** Touching the section one is in goes back to its top. */
function ToTop({ list }: { list: RefObject<Instance | null> }) {
  useScrollToTop(list);
  return null;
}

const still = <Refresh />;
/** Lists without anything to load, as in a sheet. */
export const Scroll = (props: ScrollViewProps) => <ScrollView {...props} refreshControl={props.horizontal ? undefined : still} />;
export const List = <T,>(props: FlatListProps<T>) => <FlatList {...(props as ComponentProps<typeof FlatList<T>>)} refreshControl={still} />;
