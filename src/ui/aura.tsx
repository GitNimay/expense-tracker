import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Easing, ReduceMotion, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { Glow } from './glow';

const reduceMotion = ReduceMotion.Never; // what is left with Reduce Motion on is a plain fade

/**
 * The light of the lock screen, along the bottom edge while a statement is being read. When it is done the light goes up
 * through the screen once and is gone.
 */
export function Aura({ phase }: { phase: 'off' | 'rise' | 'leave' }) {
  const still = useReducedMotion();
  const level = useSharedValue(0);
  const sweep = useSharedValue(0);
  const [lit, setLit] = useState(false);
  if (phase === 'rise' && !lit) setLit(true);
  useEffect(() => {
    const end = (finished?: boolean) => { 'worklet'; if (finished) scheduleOnRN(setLit, false); };
    if (phase === 'rise') {
      sweep.value = 0;
      level.value = withTiming(1, { duration: 900, easing: Easing.out(Easing.cubic), reduceMotion });
    } else if (phase === 'leave' && !still) sweep.value = withTiming(1, { duration: 1100, easing: Easing.linear }, end);
    else level.value = withTiming(0, { duration: 300, reduceMotion }, end);
  }, [phase, still, level, sweep]);
  return lit && <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={StyleSheet.absoluteFill}><Glow low level={level} sweep={sweep} /></View>;
}
