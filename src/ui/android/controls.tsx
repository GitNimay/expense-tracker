// The iPhone's small parts, drawn: glass, spinner, switch.
import { useEffect, type PropsWithChildren } from 'react';
import { Pressable, View, type ActivityIndicatorProps, type SwitchProps, type ViewStyle } from 'react-native';
import Animated, { cancelAnimation, Easing, interpolateColor, useAnimatedStyle, useSharedValue, withRepeat, withSpring, withTiming } from 'react-native-reanimated';
import { useColors, useDark } from '../theme.ts';

/** What glass is over an empty page: a little lighter than it, with a bright rim on black and a soft shadow on white. */
export function useGlass(): ViewStyle {
  return useDark()
    ? { backgroundColor: '#131313', borderWidth: 1, borderColor: 'rgba(255, 255, 255, 0.13)' }
    : { backgroundColor: '#ffffff', boxShadow: '0 4 24 0 rgba(0, 0, 0, 0.09)' };
}
export const Glass = ({ children, style }: PropsWithChildren<{ style: ViewStyle }>) => <View style={[style, useGlass()]}>{children}</View>;
/** Glass swells a little under the finger. */
export const GIVE = { sink: 1.1, dim: 1 };

const SPOKES = [0, 1, 2, 3, 4, 5, 6, 7];
/** `still`: it only shows that there will be one. */
export function Spinner({ size = 'small', color, still, style }: ActivityIndicatorProps & { still?: boolean }) {
  const c = useColors();
  const d = size === 'large' ? 37 : 20;
  const turn = useSharedValue(0);
  useEffect(() => {
    turn.value = 0;
    if (!still) turn.value = withRepeat(withTiming(8, { duration: 800, easing: Easing.linear }), -1);
    return () => cancelAnimation(turn);
  }, [still, turn]);
  const spin = useAnimatedStyle(() => ({ transform: [{ rotate: `${Math.floor(turn.value) * 45}deg` }] }));
  return (
    <Animated.View style={[{ width: d, height: d }, style, spin]}>
      {SPOKES.map((i) => <View key={i} style={{ position: 'absolute', left: d * 0.44, top: 0, width: d * 0.12, height: d, transform: [{ rotate: `${i * 45}deg` }] }}><View style={{ height: d * 0.28, borderRadius: d, backgroundColor: color ?? c.text3, opacity: still ? 0.8 : 0.25 + 0.75 * (i / 7) }} /></View>)}
    </Animated.View>
  );
}

const WIDE = 63, HIGH = 28, THUMB = 39;
export function Toggle({ value = false, onValueChange }: SwitchProps) {
  const dark = useDark();
  const on = useSharedValue(value ? 1 : 0);
  useEffect(() => { on.value = withSpring(value ? 1 : 0, { duration: 420, dampingRatio: 0.85 }); }, [on, value]);
  const track = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(on.value, [0, 1], dark ? ['#464649', '#30d158'] : ['#e4e4e6', '#34c759']) }));
  const thumb = useAnimatedStyle(() => ({ transform: [{ translateX: 2 + on.value * (WIDE - THUMB - 4) }] }));
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} hitSlop={8} onPress={() => onValueChange?.(!value)}>
      <Animated.View style={[{ width: WIDE, height: HIGH, borderRadius: HIGH / 2, justifyContent: 'center' }, track]}>
        <Animated.View style={[{ width: THUMB, height: HIGH - 4, borderRadius: HIGH, backgroundColor: '#ffffff' }, thumb]} />
      </Animated.View>
    </Pressable>
  );
}
