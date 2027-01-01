// Money drawn as dots: one dot is a round number of rupees, so a chart can be counted as well as compared.
import * as Haptics from 'expo-haptics';
import { useEffect, useState } from 'react';
import { Platform, Pressable, View, type GestureResponderEvent } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { formatINR } from '../analytics.ts';
import { Icon, T } from './kit.tsx';
import { useColors, type IconName } from './theme.ts';

const tick = () => { if (Platform.OS === 'ios') void Haptics.selectionAsync(); };

/** The smallest of ₹1, 2, 5, 10, 20, 50... that keeps `paise` within `most` dots. */
export function dotUnit(paise: number, most: number): number {
  for (let ten = 100; ; ten *= 10) for (const step of [1, 2, 5]) if (paise / (ten * step) <= most) return ten * step;
}
/** 1 dot is ₹200 */
export const dotWords = (unit: number) => `1 dot is ${formatINR(unit, true)}`;
const dotsFor = (paise: number, unit: number) => (paise > 0 ? Math.max(1, Math.round(paise / unit)) : 0);
/** Every dot is a zero-length line with a round cap, so hundreds of them are one shape. */
const dot = (x: number, y: number) => `M${x.toFixed(1)} ${y.toFixed(1)}h.01`;

type Stack = { key: string; /** Short, under the column. */ name: string; /** Takes the name's place where names would not fit. */ icon?: IconName; /** What VoiceOver says. */ label: string; value: number; color: string; /** Unknown, which is not the same as nothing. */ noData?: boolean };
const HIGH = 16;
/** Dots per column width, so that a chart of any size keeps round, touchable dots. */
const across = (columns: number) => (columns <= 6 ? 4 : columns <= 8 ? 3 : 2);
export const stackUnit = (stacks: Stack[]) => dotUnit(Math.max(...stacks.map((s) => s.value), 1), across(stacks.length) * HIGH);

// Apple's own spring: a length and a little give. Started again on its way, it carries on at the speed it had.
const GLIDE = { duration: 420, dampingRatio: 0.86 };
const SETTLE = { duration: 620, dampingRatio: 0.9 };
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * Columns built from dots. One that stays keeps its dots: they slide to their new place, and more fall in or the top ones
 * lift off. Without `selected` all are lit.
 */
export function DotColumns({ stacks, selected, onSelect }: { stacks: Stack[]; selected?: string | null; onSelect: (key: string) => void }) {
  const [width, setWidth] = useState(0);
  const [seen, setSeen] = useState(stacks);
  const added = stacks.filter((s) => !seen.some((x) => x.key === s.key));
  if (added.length) setSeen([...seen, ...added]);
  const wide = across(stacks.length);
  const unit = stackUnit(stacks);
  // The first column starts at the edge and the last ends at the other; one or two stay together on the left.
  const slot = Math.min((width + GAP) / stacks.length, 72);
  const cell = Math.min((slot - GAP) / wide, 13);
  const column = (s: Stack, i: number) => (
    <Column
      key={s.key} stack={s} count={i < 0 ? 0 : dotsFor(s.value, unit)} place={i} slot={slot} wide={wide} cell={cell} chosen={selected === s.key} lit={!selected || selected === s.key}
      onPress={() => { tick(); onSelect(s.key); }}
    />
  );
  return (
    // The same height whatever it shows, so that nothing below moves.
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ height: HIGH * (cell > 0 ? cell : 12) + LABEL }}>
      {width > 0 && [...stacks.map(column), ...seen.filter((s) => !stacks.some((x) => x.key === s.key)).map((s) => column(s, -1))]}
    </View>
  );
}

const LABEL = 30;
const GAP = 10;
function Column({ stack, count, place, slot, wide, cell, chosen, lit, onPress }: { stack: Stack; count: number; /** -1 once it has left. */ place: number; slot: number; wide: number; cell: number; chosen: boolean; lit: boolean; onPress: () => void }) {
  const c = useColors();
  const gone = place < 0;
  const height = HIGH * cell;
  const x = useSharedValue(Math.max(place, 0) * slot);
  const here = useSharedValue(1);
  const light = useSharedValue(1);
  const press = useSharedValue(0);
  const dots = useSharedValue(0); // how many there are
  const landed = useSharedValue(0); // how many have come to rest: it follows, and the ones between are still falling
  useEffect(() => { if (!gone) x.value = withSpring(place * slot, GLIDE); }, [x, gone, place, slot]);
  useEffect(() => { here.value = withSpring(gone ? 0 : 1, GLIDE); light.value = withSpring(lit ? 1 : 0.28, GLIDE); }, [here, light, gone, lit]);
  useEffect(() => {
    dots.value = withSpring(count, { ...GLIDE, overshootClamping: true });
    landed.value = withSpring(count, { ...SETTLE, overshootClamping: true });
  }, [dots, landed, count]);
  const style = useAnimatedStyle(() => ({ opacity: here.value, transform: [{ translateX: x.value }, { scale: 1 - press.value * 0.05 }] }));
  const shade = useAnimatedStyle(() => ({ opacity: light.value }));
  const animatedProps = useAnimatedProps(() => {
    let d = '';
    const n = Math.round(dots.value);
    for (let k = 0; k < n; k++) {
      const above = Math.max(0, k + 1 - landed.value) / wide;
      d += `M${((k % wide) + 0.5) * cell} ${height - (Math.floor(k / wide) + 0.5 + above * 0.7) * cell}h.01`;
    }
    return { d: d || 'M-9 -9' };
  });
  let none = '';
  if (!stack.value) for (let k = 0; k < wide; k++) none += dot((k + 0.5) * cell, height - 0.5 * cell);
  return (
    <AnimatedPressable
      accessibilityRole="button" accessibilityState={{ selected: chosen }} accessibilityLabel={stack.label} accessibilityElementsHidden={gone} importantForAccessibility={gone ? 'no-hide-descendants' : 'auto'} disabled={gone} onPress={onPress} hitSlop={GAP / 2}
      onPressIn={() => { press.value = withSpring(1, GLIDE); }} onPressOut={() => { press.value = withSpring(0, GLIDE); }}
      style={[{ position: 'absolute', width: wide * cell, height: height + LABEL, alignItems: 'center', justifyContent: 'space-between', transformOrigin: 'bottom' }, gone && { pointerEvents: 'none' }, style]}>
      <Animated.View style={shade}>
        <Svg width={wide * cell} height={height}>
          {!!none && <Path d={none} stroke={stack.noData ? c.cell : c.edge} strokeWidth={cell * (stack.noData ? 0.8 : 0.35)} strokeLinecap="round" />}
          <AnimatedPath animatedProps={animatedProps} stroke={stack.color} strokeWidth={cell * 0.8} strokeLinecap="round" />
        </Svg>
      </Animated.View>
      {stack.icon ? <Icon name={stack.icon} size={15} color={lit ? stack.color : c.sign} /> : <T v="mini" color={chosen ? c.ink : c.text3} numberOfLines={1} maxFontSizeMultiplier={1.2}>{stack.name}</T>}
    </AnimatedPressable>
  );
}

const TALL = 132;
const DAYS = 31;
/** A line that bends into the next one. It always has 31 points: those past its last day wait on that day. */
function Curve({ values, x, y, color, dashed }: { values: number[]; x: (i: number) => number; y: (v: number) => number; color: string; dashed?: boolean }) {
  const to = Array.from({ length: DAYS }, (_, i) => Math.min(i, values.length - 1)).flatMap((i) => [x(i), y(values[i])]);
  const shape = to.join();
  const line = useSharedValue({ from: to, to });
  const t = useSharedValue(1);
  useEffect(() => {
    const { from, to: last } = line.value;
    line.value = { from: from.map((v, i) => v + (last[i] - v) * t.value), to: shape.split(',').map(Number) };
    t.value = 0;
    t.value = withSpring(1, { ...SETTLE, overshootClamping: true });
  }, [line, t, shape]);
  const animatedProps = useAnimatedProps(() => {
    const at = (i: number) => line.value.from[i] + (line.value.to[i] - line.value.from[i]) * t.value;
    let d = `M${at(0)} ${at(1)}`;
    // Level between two days, then a soft step: a running total never curves past its own values.
    for (let i = 2; i < DAYS * 2; i += 2) {
      const middle = (at(i - 2) + at(i)) / 2;
      d += `C${middle} ${at(i - 1)} ${middle} ${at(i + 1)} ${at(i)} ${at(i + 1)}`;
    }
    return { d };
  });
  return <AnimatedPath animatedProps={animatedProps} stroke={color} strokeWidth={dashed ? 1.5 : 2.5} strokeDasharray={dashed ? '3 4' : undefined} strokeLinecap="round" fill="none" />;
}

/** Running total of this month against the one before, which is dashed. Hold and drag to read a day; `onMove(null)` is letting go. */
export function Pace({ now, before, color, at, onMove, label, value }: { now: number[]; before?: number[]; color: string; /** Index of the day shown. */ at: number; onMove: (i: number | null) => void; label: string; /** What VoiceOver says for that day. */ value: string }) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const days = Math.max(now.length, before?.length ?? 0, 2);
  const top = Math.max(...now, ...(before ?? []), 1);
  const x = (i: number) => 6 + (i / (days - 1)) * (width - 12);
  const y = (v: number) => TALL - 6 - (v / top) * (TALL - 12);
  const pick = (to: number) => { const i = Math.min(now.length - 1, Math.max(0, to)); if (i !== at) tick(); onMove(i); };
  const touch = ({ nativeEvent: e }: GestureResponderEvent) => {
    const px = e.locationX ?? (e as unknown as MouseEvent).offsetX;
    if (width && Number.isFinite(px)) pick(Math.round(((px - 6) / (width - 12)) * (days - 1)));
  };
  return (
    <View
      accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => pick(at + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onResponderGrant={touch} onResponderMove={touch} onResponderRelease={() => onMove(null)} onResponderTerminate={() => onMove(null)} style={{ height: TALL }}>
      {width > 0 && now.length > 0 && (
        <View pointerEvents="none">
          <Svg width={width} height={TALL}>
            {before && <Curve values={before} x={x} y={y} color={c.sign} dashed />}
            <Curve values={now} x={x} y={y} color={color} />
          </Svg>
          <Marker x={x(at)} y={y(now[at])} color={color} />
        </View>
      )}
    </View>
  );
}

function Marker({ x, y, color }: { x: number; y: number; color: string }) {
  const c = useColors();
  const left = useSharedValue(x);
  const top = useSharedValue(y);
  useEffect(() => { left.value = withSpring(x, { duration: 220, dampingRatio: 1 }); top.value = withSpring(y, { duration: 220, dampingRatio: 1 }); }, [left, top, x, y]);
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: left.value - 7 }, { translateY: top.value - 7 }] }));
  return <Animated.View style={[{ position: 'absolute', width: 14, height: 14, borderRadius: 7, borderWidth: 2.5, borderColor: c.canvas, backgroundColor: color }, style]} />;
}
