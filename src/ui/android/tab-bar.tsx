// The iPhone's tab bar: a capsule of glass that floats over the page, a soft pill behind the section in view, and out of
// the way, as one round button, while the page is moved on.
import { BlurTargetView, BlurView } from 'expo-blur';
import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, type ComponentRef, type PropsWithChildren } from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FONT, ICONS, useColors, useDark, type IconName } from '../theme.ts';
import { tuck, tucked } from './scroll.tsx';
import { Pictogram } from './symbol.tsx';

/** `size`: of the symbol, as iOS has it. `least`: how narrow its pill may get, which is its name and 16 at either side. */
const TABS: Record<string, { label: string; icon: IconName; size: number; least: number }> = {
  '(summary)': { label: 'Home', icon: ICONS.home, size: 30, least: 60 }, dashboard: { label: 'Dashboard', icon: ICONS.dashboard, size: 26, least: 84 }, spending: { label: 'Spending', icon: ICONS.spending, size: 35, least: 77 },
  invest: { label: 'Invest', icon: ICONS.invest, size: 30, least: 61 }, history: { label: 'Activity', icon: ICONS.activity, size: 30, least: 68 },
};
const HIGH = 62, SIDE = 21, INSET = 4, LAP = 8, SMALL = 62;
const MOVE = { duration: 420, dampingRatio: 0.85 };

/** What the glass shows a blurred picture of: the section in view. */
const targets: Record<string, { current: ComponentRef<typeof View> | null }> = {};
export const BlurTarget = ({ name, children }: PropsWithChildren<{ name: string }>) => <BlurTargetView ref={(targets[name] ??= { current: null })} style={{ flex: 1 }}>{children}</BlurTargetView>;

/** Each at least as wide as its name needs, the rest shared evenly; neighbours overlap a little. */
function places(names: string[], width: number) {
  const room = width + LAP * (names.length - 1);
  const least = names.map((n) => TABS[n].least);
  let each = room / names.length;
  for (let i = 0; i < names.length; i++) {
    const wide = least.filter((w) => w > each);
    each = (room - wide.reduce((n, w) => n + w, 0)) / (names.length - wide.length);
  }
  let x = 0;
  return least.map((w) => { const wide = Math.max(w, each), at = { x, wide }; x += wide - LAP; return at; });
}

export function TabBar({ state, emitter, navigateToTab }: BottomTabBarProps) {
  const c = useColors();
  const dark = useDark();
  const insets = useSafeAreaInsets();
  const full = useWindowDimensions().width - 2 * SIDE;
  const names = state.routes.map((r) => r.name);
  const at = places(names, full - 2 * INSET);
  const now = at[state.index];
  const x = useSharedValue(now.x), wide = useSharedValue(now.wide);
  useEffect(() => { x.value = withSpring(now.x, MOVE); wide.value = withSpring(now.wide, MOVE); }, [x, wide, now.x, now.wide]);
  useEffect(() => tuck(0), [state.index]);

  const press = (key: string, focused: boolean) => {
    const event = emitter.emit({ type: 'tabPress', target: key, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) navigateToTab(key);
  };
  const bar = useAnimatedStyle(() => ({ width: full + (SMALL - full) * tucked.value }));
  const all = useAnimatedStyle(() => ({ opacity: Math.max(0, 1 - tucked.value * 2.5), pointerEvents: tucked.value > 0.5 ? 'none' : 'auto' }));
  const one = useAnimatedStyle(() => ({ opacity: Math.max(0, tucked.value * 2.5 - 1.5), pointerEvents: tucked.value > 0.5 ? 'auto' : 'none' }));
  const pill = useAnimatedStyle(() => ({ width: wide.value, transform: [{ translateX: x.value }] }));
  // Above the handle of the gestures as on the iPhone, and clear of the three buttons where a phone has those.
  const bottom = insets.bottom > 34 ? insets.bottom + 8 : SIDE;
  return (
    <>
      <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: bottom + HIGH + 16, experimental_backgroundImage: `linear-gradient(to bottom, ${c.canvas}00, ${c.canvas}cc 75%, ${c.canvas}d9)` }} />
      <Animated.View style={[{ position: 'absolute', left: SIDE, bottom, height: HIGH, borderRadius: HIGH / 2, overflow: 'hidden', boxShadow: dark ? undefined : '0 8 40 0 rgba(0, 0, 0, 0.12)' }, bar]}>
        <BlurView blurTarget={targets[names[state.index]]} blurMethod="dimezisBlurViewSdk31Plus" intensity={18} blurReductionFactor={1} tint={dark ? 'dark' : 'light'} style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { borderRadius: HIGH / 2, backgroundColor: dark ? 'rgba(28, 28, 28, 0.78)' : 'rgba(255, 255, 255, 0.76)', borderWidth: 1, borderColor: dark ? 'rgba(255, 255, 255, 0.13)' : 'rgba(255, 255, 255, 0.9)' }]} />
        <Animated.View accessibilityRole="tablist" style={[{ position: 'absolute', left: INSET, top: INSET, bottom: INSET, width: full - 2 * INSET }, all]}>
          <Animated.View style={[{ position: 'absolute', top: 0, bottom: 0, left: 0, borderRadius: HIGH / 2, backgroundColor: dark ? 'rgba(255, 255, 255, 0.145)' : 'rgba(0, 0, 0, 0.075)' }, pill]} />
          {state.routes.map((route, i) => {
            const { label, icon, size } = TABS[route.name];
            const on = i === state.index;
            return (
              <Pressable
                key={route.key} accessibilityRole="tab" accessibilityLabel={label} accessibilityState={{ selected: on }} onPress={() => press(route.key, on)}
                style={{ position: 'absolute', left: at[i].x, width: at[i].wide, top: 0, bottom: 0, alignItems: 'center' }}>
                <View style={{ height: 40, justifyContent: 'center' }}><Pictogram name={icon} size={size} color={c.ink} /></View>
                <Text allowFontScaling={false} style={{ marginTop: -5, fontFamily: FONT.medium, fontSize: 10, lineHeight: 12, includeFontPadding: false, color: c.ink }}>{label}</Text>
              </Pressable>
            );
          })}
        </Animated.View>
        <Animated.View style={[{ position: 'absolute', left: 0, top: 0, width: SMALL, height: HIGH }, one]}>
          <Pressable accessibilityRole="button" accessibilityLabel={`${TABS[names[state.index]].label}. Shows all sections`} onPress={() => tuck(0)} style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
            <Pictogram name={TABS[names[state.index]].icon} size={TABS[names[state.index]].size} color={c.ink} />
          </Pressable>
        </Animated.View>
      </Animated.View>
    </>
  );
}
