import { useEffect } from 'react';
import { useWindowDimensions } from 'react-native';
import Animated, { cancelAnimation, Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withRepeat, withSequence, withTiming } from 'react-native-reanimated';
import Svg, { Defs, Ellipse, RadialGradient, Stop } from 'react-native-svg';
import { useDark } from './theme.ts';

const LIGHTS = [['#6d3cf0', 0.06, 0.72], ['#f58ac6', 0.5, 0.95], ['#ffab4a', 0.95, 0.68]] as const;

/**
 * Light that comes up from the bottom of the screen while a statement is being read, and leaves through the top when it
 * is done. The only decoration in the app, kept for the one moment money is being moved into it.
 */
export function Aura({ phase }: { phase: 'off' | 'rise' | 'leave' }) {
  const { width, height } = useWindowDimensions();
  const dark = useDark();
  const still = useReducedMotion();
  const tall = height * 0.62; // as much again by half is below the screen, so that no cut edge shows on the way up
  const lift = useSharedValue(0); // 0 below the screen, 1 risen, 2 gone through the top
  const sway = useSharedValue(0);
  useEffect(() => {
    if (phase === 'rise') lift.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.exp) });
    if (phase === 'leave') lift.value = withTiming(2, { duration: 1100, easing: Easing.inOut(Easing.cubic) });
    if (phase === 'off') lift.value = lift.value > 1 ? 0 : withTiming(0, { duration: 300 }); // once gone it must not come back down
    if (phase === 'rise') sway.value = withRepeat(withSequence(withTiming(1, { duration: 1700, easing: Easing.inOut(Easing.sin) }), withTiming(-1, { duration: 1700, easing: Easing.inOut(Easing.sin) })), -1, true);
    else cancelAnimation(sway);
  }, [phase, lift, sway]);
  const style = useAnimatedStyle(() => ({
    opacity: lift.value < 1 ? lift.value : Math.max(0, 2 - lift.value) ** 0.6,
    transform: [{ translateY: lift.value < 1 ? (1 - lift.value) * tall : (1 - lift.value) * height }, { translateX: sway.value * width * 0.07 }, { scaleX: 1.25 + sway.value * 0.08 }],
  }));
  if (still) return null; // Reduce Motion: the line of text says it all
  return (
    <Animated.View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={[{ position: 'absolute', left: 0, bottom: -tall / 2, height: tall * 1.5 }, style]}>
      <Svg width={width} height={tall * 1.5}>
        <Defs>
          {LIGHTS.map(([color]) => (
            <RadialGradient key={color} id={color.slice(1)}><Stop offset="0" stopColor={color} stopOpacity={dark ? 0.85 : 0.7} /><Stop offset="0.45" stopColor={color} stopOpacity={dark ? 0.38 : 0.32} /><Stop offset="1" stopColor={color} stopOpacity={0} /></RadialGradient>
          ))}
        </Defs>
        {LIGHTS.map(([color, x, y]) => <Ellipse key={color} cx={width * x} cy={tall * y} rx={width * 0.62} ry={tall * 0.52} fill={`url(#${color.slice(1)})`} />)}
      </Svg>
    </Animated.View>
  );
}
