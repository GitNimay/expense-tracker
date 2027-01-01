// Money drawn as tiny square pixels on one 4 point grid: a pixel is a round number of rupees, so a chart is a fine texture
// with a shape, and its height is a count. Nothing is a view per pixel: a column is a dozen dashed lines in one path.
import { memo, useEffect, useId, useMemo, useState } from 'react';
import { Pressable, View, type GestureResponderEvent } from 'react-native';
import Animated, { useAnimatedProps, useAnimatedStyle, useSharedValue, withDelay, withSpring, type SharedValue } from 'react-native-reanimated';
import Svg, { Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { formatINR } from '../analytics.ts';
import { tick } from './haptics.ts';
import { Icon, T } from './kit.tsx';
import { useColors, useDark, type IconName } from './theme.ts';

// Whole points, so every edge falls on a device pixel at 2x and 3x.
const PITCH = 4;
const SIDE = 3;
/** Along a line, this makes squares: the line is as thick as a pixel is long. */
const SQUARES = `${SIDE} ${PITCH - SIDE}`;

/** The smallest round amount that keeps `paise` within `most` pixels: ₹1, 2, 5, 10, 20... or closer with more `steps`. */
export function pixelUnit(paise: number, most: number, steps = [1, 2, 5]): number {
  for (let ten = 100; ; ten *= 10) for (const step of steps) if (paise / (ten * step) <= most && (ten * step) % 100 === 0) return ten * step;
}
/** 1 pixel is ₹200 */
export const pixelWords = (unit: number) => `1 pixel is ${formatINR(unit, true)}`;

/** The same colour in more light or in less. Its channels keep their proportions, so neither end goes grey or changes hue. */
function shade(hex: string, lit: boolean, dark: boolean): string {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const gain = lit ? (1 + 255 / Math.max(...rgb)) / 2 : dark ? 0.56 : 0.74;
  return '#' + rgb.map((v) => Math.round(lit ? v * gain + (255 - v * gain) * 0.2 : v * gain).toString(16).padStart(2, '0')).join('');
}
const useShades = (color: string) => { const dark = useDark(); return useMemo(() => [shade(color, true, dark), shade(color, false, dark)], [color, dark]); };

/** Always the same number from 0 to 1 for the same two. */
function chance(a: number, b: number) { 'worklet'; const n = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return n - Math.floor(n); }

// Apple's own spring: a length and a little give. Started again on its way, it carries on at the speed it had.
const GLIDE = { duration: 420, dampingRatio: 0.86 };
const FALL = { duration: 560, dampingRatio: 1, overshootClamping: true };
const SETTLE = { duration: 1000, dampingRatio: 1, overshootClamping: true };
const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

type Stack = { key: string; /** Short, under the column. */ name: string; /** Takes the name's place where names would not fit. */ icon?: IconName; /** What VoiceOver says. */ label: string; value: number; color: string; /** Unknown, which is not the same as nothing. */ noData?: boolean };
const ROWS = 52;
const HEIGHT = ROWS * PITCH;
const LABEL = 30;
const GAP = 10;
const SLOT = 74;

/**
 * Columns built from pixels. One that stays keeps its pixels: it slides to its new place, and more fall in or the top ones
 * lift off. Without `selected` all are lit.
 */
export function PixelColumns({ stacks, selected, onSelect }: { stacks: Stack[]; selected?: string | null; onSelect: (key: string) => void }) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const [seen, setSeen] = useState(stacks);
  const added = stacks.filter((s) => !seen.some((x) => x.key === s.key));
  if (added.length) setSeen([...seen, ...added]);
  // The first column starts at one edge and the last ends at the other; a few stay together in the middle.
  const wide = Math.max(3, Math.min(14, Math.floor((Math.min((width + GAP) / stacks.length, SLOT) - GAP) / PITCH)));
  const step = Math.min(SLOT, (width - wide * PITCH + 1) / Math.max(1, stacks.length - 1));
  const start = (width - wide * PITCH + 1 - step * (stacks.length - 1)) / 2;
  const unit = pixelUnit(Math.max(...stacks.map((s) => s.value), 1), wide * ROWS, [1, 1.5, 2, 3, 4, 5, 6, 7, 8, 9]);
  const column = (s: Stack, i: number) => (
    <Column
      key={s.key} stack={s} count={i < 0 || s.value <= 0 ? 0 : Math.max(1, Math.round(s.value / unit))} place={i} left={Math.round(start + i * step)} wide={wide} chosen={selected === s.key} lit={!selected || selected === s.key}
      onPress={() => { tick(); onSelect(s.key); }}
    />
  );
  return (
    <View onLayout={(e) => setWidth(Math.floor(e.nativeEvent.layout.width))}>
      {/* The same height whatever it shows, so that nothing below moves. */}
      <View style={{ height: HEIGHT + LABEL }}>
        {width > 0 && [...stacks.map(column), ...seen.filter((s) => !stacks.some((x) => x.key === s.key)).map((s) => column(s, -1))]}
      </View>
      <T v="mini" num color={c.text3} style={{ marginTop: 10, textAlign: 'center' }}>{pixelWords(unit)}</T>
    </View>
  );
}

function Column({ stack, count, place, left, wide, chosen, lit, onPress }: { stack: Stack; count: number; /** -1 once it has left. */ place: number; left: number; wide: number; chosen: boolean; lit: boolean; onPress: () => void }) {
  const c = useColors();
  const id = useId();
  const [top, base] = useShades(stack.color);
  const gone = place < 0;
  const x = useSharedValue(Math.max(left, 0));
  const here = useSharedValue(1);
  const light = useSharedValue(lit ? 1 : 0.34);
  const sent = useSharedValue(0); // how many pixels are on their way
  const landed = useSharedValue(0); // how many have come to rest: it follows, and the ones between are still falling
  useEffect(() => { if (!gone) x.value = withSpring(left, GLIDE); }, [x, gone, left]);
  useEffect(() => { here.value = withSpring(gone ? 0 : 1, GLIDE); light.value = withSpring(lit ? 1 : 0.34, GLIDE); }, [here, light, gone, lit]);
  useEffect(() => {
    const wait = Math.max(place, 0) * 45;
    sent.value = withDelay(wait, withSpring(count, FALL));
    landed.value = withDelay(wait, withSpring(count, SETTLE));
  }, [sent, landed, count]); // eslint-disable-line react-hooks/exhaustive-deps -- changing place is a slide, not a fall
  const style = useAnimatedStyle(() => ({ opacity: here.value, transform: [{ translateX: x.value }] }));
  const shading = useAnimatedStyle(() => ({ opacity: light.value }));
  const pile = useAnimatedProps(() => {
    const falling = sent.value - landed.value;
    const loose = Math.min(1, Math.abs(falling) / (wide * 5));
    let d = '';
    for (let k = 0; k < wide; k++) {
      const at = k * PITCH + SIDE / 2;
      // While pixels fall every lane is at its own height; at rest they agree, and the last row is filled from the left.
      const high = Math.floor((landed.value + falling * 0.5 * chance(k, 1) + wide - 1 - k + 0.01) / wide);
      if (high > 0) d += `M${at} ${HEIGHT}V${HEIGHT - high * PITCH}`;
      if (loose > 0.04) for (let j = 2; j < 5; j++) {
        const phase = chance(k, j) * 7 - landed.value / (wide * 7);
        const row = high + 1 + Math.floor((phase - Math.floor(phase)) * 16 * loose);
        if (row < ROWS && chance(k, j + 9) < loose) d += `M${at} ${HEIGHT - row * PITCH}v${-SIDE}`;
      }
    }
    return { d: d || 'M-9 -9' };
  });
  const width = wide * PITCH;
  return (
    <AnimatedPressable
      accessibilityRole="button" accessibilityState={{ selected: chosen }} accessibilityLabel={stack.label} accessibilityElementsHidden={gone} importantForAccessibility={gone ? 'no-hide-descendants' : 'auto'} disabled={gone} onPress={onPress} hitSlop={GAP / 2}
      style={[{ position: 'absolute', width, height: HEIGHT + LABEL, justifyContent: 'space-between' }, gone && { pointerEvents: 'none' }, style]}>
      <Animated.View style={shading}>
        <Svg width={width} height={HEIGHT}>
          <Defs>
            <LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} x2={0} y1={HEIGHT - Math.max(4, count / wide) * PITCH} y2={HEIGHT}>
              <Stop offset={0} stopColor={top} /><Stop offset={0.4} stopColor={stack.color} /><Stop offset={1} stopColor={base} />
            </LinearGradient>
          </Defs>
          {!stack.value && <Path d={`M0 ${HEIGHT - PITCH + SIDE / 2}h${width}`} stroke={c.sign} strokeWidth={SIDE} strokeDasharray={stack.noData ? `${SIDE} ${PITCH * 2 - SIDE}` : SQUARES} fill="none" />}
          <AnimatedPath animatedProps={pile} stroke={`url(#${id})`} strokeWidth={SIDE} strokeDasharray={SQUARES} fill="none" />
          {chosen && <Gleam landed={landed} wide={wide} />}
        </Svg>
      </Animated.View>
      {/* Centred on the pixels, which end a gap before the column does. */}
      <View style={{ width: width - PITCH + SIDE, alignItems: 'center' }}>
        {stack.icon ? <Icon name={stack.icon} size={15} color={lit ? stack.color : c.sign} /> : <T v="mini" color={chosen ? c.ink : c.text3} numberOfLines={1} maxFontSizeMultiplier={1.2}>{stack.name}</T>}
      </View>
    </AnimatedPressable>
  );
}

/** A soft band of light that passes up through a column once, when it is picked. */
function Gleam({ landed, wide }: { landed: SharedValue<number>; wide: number }) {
  const at = useSharedValue(-10);
  useEffect(() => { at.value = withSpring(ROWS + 16, { duration: 1100, dampingRatio: 1 }); }, [at]);
  return [8, 5, 2].map((reach) => <Band key={reach} {...{ at, reach, landed, wide }} />);
}
function Band({ at, reach, landed, wide }: { at: SharedValue<number>; reach: number; landed: SharedValue<number>; wide: number }) {
  const animatedProps = useAnimatedProps(() => {
    let d = '';
    for (let k = 0; k < wide; k++) {
      const middle = at.value - k * 0.4; // a slant
      const from = Math.max(0, Math.round(middle - reach));
      const to = Math.min(Math.floor((landed.value + wide - 1 - k + 0.01) / wide), Math.round(middle + reach));
      if (to > from) d += `M${k * PITCH + SIDE / 2} ${HEIGHT - from * PITCH}V${HEIGHT - to * PITCH}`;
    }
    return { d: d || 'M-9 -9' };
  });
  return <AnimatedPath animatedProps={animatedProps} stroke="#ffffff" strokeOpacity={0.26} strokeWidth={SIDE} strokeDasharray={SQUARES} fill="none" />;
}

const BAR = 2;
/** A share of something, as a thin bar of the same pixels. `ratio` 1 fills the width. */
export function PixelBar({ ratio, color }: { ratio: number; color: string }) {
  const [cells, setCells] = useState(0);
  return (
    <View style={{ height: BAR * PITCH - 1 }} onLayout={(e) => setCells(Math.floor((e.nativeEvent.layout.width + 1) / PITCH))}>
      {cells > 0 && <Bar count={Math.max(1, Math.round(Math.min(1, ratio) * cells * BAR))} cells={cells} color={color} />}
    </View>
  );
}
function Bar({ count, cells, color }: { count: number; cells: number; color: string }) {
  const id = useId();
  const [top, base] = useShades(color);
  const at = useSharedValue(count);
  useEffect(() => { at.value = withSpring(count, { ...SETTLE, duration: 620 }); }, [at, count]);
  const animatedProps = useAnimatedProps(() => {
    const n = Math.round(at.value);
    let d = '';
    for (let row = 0; row < BAR; row++) {
      const length = Math.floor((n + BAR - 1 - row) / BAR);
      if (length > 0) d += `M0 ${(BAR - 1 - row) * PITCH + SIDE / 2}h${length * PITCH}`;
    }
    return { d: d || 'M-9 -9' };
  });
  return (
    <Svg width={cells * PITCH} height={BAR * PITCH}>
      <Defs>
        <LinearGradient id={id} gradientUnits="userSpaceOnUse" x1={0} x2={Math.max(4, count / BAR) * PITCH} y1={0} y2={0}>
          <Stop offset={0} stopColor={base} /><Stop offset={0.6} stopColor={color} /><Stop offset={1} stopColor={top} />
        </LinearGradient>
      </Defs>
      <AnimatedPath animatedProps={animatedProps} stroke={`url(#${id})`} strokeWidth={SIDE} strokeDasharray={SQUARES} fill="none" />
    </Svg>
  );
}

const TALL = 140;
/** Kept free above the line for the amount under the finger. */
const HEAD = 22;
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
    t.value = withSpring(1, { ...SETTLE, duration: 620 });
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
  return <AnimatedPath animatedProps={animatedProps} stroke={color} strokeWidth={2} strokeDasharray={dashed ? '2 3' : undefined} strokeLinecap={dashed ? 'butt' : 'round'} fill="none" />;
}

/** The order in which a 4 by 4 tile fills up, spread as evenly as it can be at every step. */
const ORDER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const FADE = 92; // from the line until nothing is left
/** Pixels under a line, close together where they touch it and fewer further down. They arrive in four waves, sparse to dense. A finger on the chart draws none of it again. */
const Dither = memo(function Dither({ values, x, y, width, color }: { values: number[]; x: (i: number) => number; y: (v: number) => number; width: number; color: string; /** Changes with the line's shape. */ shape: string }) {
  const waves = ['', '', '', ''];
  const step = x(1) - x(0);
  for (let px = Math.ceil(x(0) / PITCH) * PITCH; px + SIDE <= x(values.length - 1); px += PITCH) {
    const along = (px + SIDE / 2 - x(0)) / step;
    const i = Math.min(Math.floor(along), values.length - 2);
    // The line's own bend, solved for this x.
    let [low, high] = [0, 1];
    for (let n = 0; n < 9; n++) { const t = (low + high) / 2; if (1.5 * t - 1.5 * t * t + t * t * t < along - i) low = t; else high = t; }
    const line = y(values[i] + (values[i + 1] - values[i]) * low * low * (3 - 2 * low));
    for (let py = Math.ceil((line + 2) / PITCH) * PITCH; py + SIDE <= HEAD + TALL; py += PITCH) {
      const order = ORDER[((py / PITCH) % 4) * 4 + ((px / PITCH) % 4)];
      if ((1 - (py - line) / FADE) ** 1.5 * 16 > order + 0.5 && py - line < FADE) waves[order >> 2] += `M${px} ${py}h${SIDE}v${SIDE}h${-SIDE}z`;
    }
  }
  return waves.map((d, i) => <Wave key={i} d={d} wait={160 + i * 90} width={width} color={color} />);
}, (a, b) => a.shape === b.shape && a.color === b.color);
function Wave({ d, wait, width, color }: { d: string; wait: number; width: number; color: string }) {
  const light = useSharedValue(0);
  useEffect(() => { light.value = withDelay(wait, withSpring(1, { duration: 500, dampingRatio: 1 })); }, [light, wait]);
  const style = useAnimatedStyle(() => ({ opacity: light.value }));
  return !!d && <Animated.View style={[{ position: 'absolute' }, style]}><Svg width={width} height={HEAD + TALL}><Path d={d} fill={color} fillOpacity={0.5} /></Svg></Animated.View>;
}

/** Running total of this month against the one before, which is dashed. Hold and drag to read a day; `onMove(null)` is letting go. */
export function Pace({ now, before, color, at, onMove, label, value, mark }: { now: number[]; before?: number[]; color: string; /** Index of the day shown. */ at: number; onMove: (i: number | null) => void; label: string; /** What VoiceOver says for that day. */ value: string; /** Shown over the day while it is held. */ mark?: string }) {
  const c = useColors();
  const [width, setWidth] = useState(0);
  const days = Math.max(now.length, before?.length ?? 0, 2);
  const top = Math.max(...now, ...(before ?? []), 1);
  const x = (i: number) => 2 + (i / (days - 1)) * (width - 8);
  const y = (v: number) => HEAD + TALL - 2 - (v / top) * (TALL - 6);
  const shape = [width, top, days, ...now].join();
  const pick = (to: number) => { const i = Math.min(now.length - 1, Math.max(0, to)); if (i !== at) tick(); onMove(i); };
  const touch = ({ nativeEvent: e }: GestureResponderEvent) => {
    const px = e.locationX ?? (e as unknown as MouseEvent).offsetX;
    if (width && Number.isFinite(px)) pick(Math.round(((px - 2) / (width - 8)) * (days - 1)));
  };
  return (
    <View
      accessible accessibilityRole="adjustable" accessibilityLabel={label} accessibilityValue={{ text: value }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]} onAccessibilityAction={(e) => pick(at + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)} onStartShouldSetResponder={() => true} onResponderGrant={touch} onResponderMove={touch} onResponderRelease={() => onMove(null)} onResponderTerminate={() => onMove(null)} style={{ height: HEAD + TALL }}>
      {width > 0 && now.length > 0 && (
        <View pointerEvents="none">
          {now.length > 1 && <Dither key={shape} shape={shape} values={now} x={x} y={y} width={width} color={color} />}
          <Svg width={width} height={HEAD + TALL}>
            {before && <Curve values={before} x={x} y={y} color={c.sign} dashed />}
            <Curve values={now} x={x} y={y} color={color} />
          </Svg>
          <Marker x={x(at)} y={y(now[at])} width={width} color={color} mark={mark} />
        </View>
      )}
    </View>
  );
}

const MARK = 150;
function Marker({ x, y, width, color, mark }: { x: number; y: number; width: number; color: string; mark?: string }) {
  const c = useColors();
  const left = useSharedValue(x);
  const top = useSharedValue(y);
  const held = !!mark;
  useEffect(() => {
    const go = held ? { duration: 220, dampingRatio: 1 } : { ...SETTLE, duration: 620 }; // with the finger, or with the line it ends
    left.value = withSpring(x, go);
    top.value = withSpring(y, go);
  }, [left, top, x, y]); // eslint-disable-line react-hooks/exhaustive-deps -- only a new place starts a move
  const head = useAnimatedStyle(() => ({ transform: [{ translateX: left.value - 6 }, { translateY: top.value - 6 }] }));
  const hair = useAnimatedStyle(() => ({ transform: [{ translateX: left.value - 0.5 }] }));
  const words = useAnimatedStyle(() => ({ transform: [{ translateX: Math.min(width - MARK, Math.max(0, left.value - MARK / 2)) }] }));
  const edge = x < MARK / 2 ? 'left' : x > width - MARK / 2 ? 'right' : 'center';
  return (
    <>
      {mark && <Animated.View style={[{ position: 'absolute', top: HEAD, width: 1, height: TALL, backgroundColor: c.sign }, hair]} />}
      {mark && <Animated.View style={[{ position: 'absolute', width: MARK }, words]}><T v="mini" num color={c.ink} style={{ textAlign: edge }} numberOfLines={1} maxFontSizeMultiplier={1.3}>{mark}</T></Animated.View>}
      <Animated.View style={[{ position: 'absolute', width: 12, height: 12, borderWidth: 2, borderColor: c.canvas, backgroundColor: color }, head]} />
    </>
  );
}
