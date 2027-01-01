/* eslint-disable react-hooks/immutability -- shared values are made to be written */
// The month as a field of tiny pixels. The phone's graphics chip draws it: every point on screen works out which pixel it
// lies in and what that pixel is doing, so thousands cost the same as one and nothing is kept per pixel.
import { Canvas, Rect, Shader, Skia } from '@shopify/react-native-skia';
import { useIsFocused } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { PixelRatio, View } from 'react-native';
import { Easing, useAnimatedReaction, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { BAR_HIGH } from './bloom-size.ts';

export type Part = { key: string; color: string; share: number };
/** A line of the list: where its bar goes, and which stretch of the whole (0 to 1) it stands for. */
export type Bar = { y: number; from: number; to: number };
export type BloomProps = {
  parts: Part[]; bars: Bar[]; /** Left edge and full width of a bar. */ barX: number; barWidth: number;
  width: number; height: number; /** Centre and radius of the bloom. */ cx: number; cy: number; radius: number; dark: boolean;
  scroll: SharedValue<number>; /** Index of the picked part, or -1. */ picked: SharedValue<number>;
  /** The finger on the bloom; x is negative when there is none. */ finger: SharedValue<{ x: number; y: number }>; /** Where and when it was last tapped. */ tapped: SharedValue<{ x: number; y: number; n: number }>; /** Sideways pull of a swipe. */ pull: SharedValue<number>;
};

/** Parts and bars the shader has room for. The smallest parts beyond that share the last place. */
const PARTS = 28, BARS = 7;

const effect = Skia.RuntimeEffect.Make(`
uniform float2 center; uniform float radius; uniform float pitch; uniform float aa; uniform float dark;
uniform float t; uniform float born; uniform float turn; uniform float rise; uniform float drag;
uniform float sel; uniform float selT; uniform float3 finger; uniform float3 tap;
uniform float cutA[${PARTS}]; uniform float3 colA[${PARTS}]; uniform float cutB[${PARTS}]; uniform float3 colB[${PARTS}];
uniform float4 area; uniform float3 bars[${BARS}];

float hash(float2 p) { p = fract(p * float2(0.1031, 0.1030) + 7.13); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
// Broad, slow light: waves bent by waves.
float flow(float2 p) {
  float2 q = p * 0.011;
  q += 0.9 * float2(sin(q.y * 1.7 + t * 0.55), cos(q.x * 1.4 - t * 0.45));
  q += 0.5 * float2(sin(q.y * 2.3 - t * 0.35), cos(q.x * 2.9 + t * 0.6));
  return 0.5 + 0.5 * sin(q.x + q.y + t * 0.5);
}
float square(float2 f, float h) { float2 d = abs(f) - h; return clamp(0.5 - max(d.x, d.y) / aa, 0.0, 1.0); }

half4 main(float2 p) {
  float2 q = p - center;
  q.x -= drag;
  // Nothing of the bloom is ever below it, so the words and bars there are left alone.
  if (rise < 1.0 && q.y < radius * 1.15 && abs(q.x) < radius * 1.1) {
    // Scrolling lifts it out through the top in one piece, a little ahead of the page, while its pixels go out one by one.
    q.y += rise * rise * radius * 0.9;
    float2 id = floor(q / pitch);
    float2 at = (id + 0.5) * pitch;
    float h1 = hash(id), h2 = hash(id + 91.7);
    float away = length(at) / radius;
    float rank = away * away;
    // The rim is dust: fewer and smaller pixels, and a few beyond it.
    float rim = smoothstep(0.80, 1.09, away);
    if (rim < 1.0 && h2 > rim * 1.02 - 0.04) {
      bool next = turn > h2 * 0.55 + away * 0.45;
      // Parts dissolve into each other: half the jitter is pixel by pixel, half drifts slowly.
      float where = clamp(rank + (h1 - 0.5) * 0.17 * smoothstep(0.0, 0.25, rank) + 0.035 * sin(atan(q.y, q.x) * 3.0 + t * 0.4), 0.0, 0.9999);
      int mine = 0; float3 col = float3(0.0);
      for (int i = 0; i < ${PARTS}; i++) {
        if (where < (next ? cutB[i] : cutA[i])) { col = next ? colB[i] : colA[i]; mine = i; break; }
      }
      float light = flow(at + center);
      float size = (0.27 + 0.12 * light) * (1.0 - 0.45 * rim);
      // A pixel that is changing month blinks out and back.
      size *= 1.0 - 0.9 * smoothstep(0.16, 0.0, abs(turn - h2 * 0.55 - away * 0.45)) * step(0.001, turn) * step(turn, 0.999);
      bool chosen = float(mine) == sel;
      size *= mix(1.0, chosen ? 1.12 : 0.34, selT);
      // The finger opens a hole with a raised rim.
      float d = length(at - finger.xy);
      size *= 1.0 + finger.z * (0.28 * exp(-pow((d - 50.0) / 15.0, 2.0)) - 0.9 * exp(-pow(d / 30.0, 2.0)));
      float ring = exp(-pow((length(at - tap.xy) - tap.z * 330.0) / 20.0, 2.0)) * exp(-tap.z * 2.4);
      size *= 1.0 + 0.22 * ring;
      // Born from the heart outwards, each a moment before or after its neighbours.
      size *= smoothstep(0.0, 0.22, born * 1.5 - away - h1 * 0.28);
      size *= 1.0 - smoothstep(h1 * 0.6, h1 * 0.6 + 0.4, rise);
      float3 shine = dark > 0.5 ? float3(1.0) : float3(1.0, 0.98, 0.95);
      col *= dark > 0.5 ? 0.80 + 0.28 * light : 1.04 - 0.16 * light;
      col = mix(col, shine, (dark > 0.5 ? 0.42 : 0.26) * light * light * light + 0.5 * ring);
      float a = square(q - at, min(size, 0.47) * pitch) * mix(1.0, chosen ? 1.0 : 0.55, selT);
      return half4(half3(clamp(col, 0.0, 1.0) * a), a);
    }
  }
  // area: left, width, pixel, widest share
  float step_ = area.z;
  float cells = floor(area.y / step_);
  if (p.x < area.x || p.x > area.x + cells * step_) return half4(0.0);
  for (int i = 0; i < ${BARS}; i++) {
    float3 b = bars[i];
    if (b.x < 0.0 || p.y < b.x || p.y >= b.x + 3.0 * step_) continue;
    float2 o = float2(p.x - area.x, p.y - b.x);
    float2 id = floor(o / step_);
    float total = max(1.0, floor((b.z - b.y) / area.w * cells * 3.0 + 0.5));
    float k = id.x * 3.0 + id.y;
    if (k >= total) return half4(0.0);
    float h = hash(id + float(i) * 17.0);
    float grown = smoothstep(0.0, 0.12, born * 1.55 - 0.35 - float(i) * 0.07 - id.x / cells * 0.55 - h * 0.12);
    float where = b.y + (b.z - b.y) * (k + 0.5) / total;
    bool next = turn > h * 0.5 + id.x / cells * 0.5;
    float3 col = float3(0.0); int mine = 0;
    for (int j = 0; j < ${PARTS}; j++) if (where < (next ? cutB[j] : cutA[j])) { col = next ? colB[j] : colA[j]; mine = j; break; }
    float light = flow(p * 1.3);
    col = mix(col * (dark > 0.5 ? 0.82 + 0.25 * light : 1.0), float3(1.0), 0.22 * light * light * light);
    float a = square(o - (id + 0.5) * step_, 0.375 * step_ * grown) * mix(1.0, float(mine) == sel ? 1.0 : 0.3, selT);
    return half4(half3(clamp(col, 0.0, 1.0) * a), a);
  }
  return half4(0.0);
}`);

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
/** Where each part ends, and its colour, filled up to the length the shader expects. */
function table(parts: Part[]) {
  const cut: number[] = [], col: number[] = [];
  let sum = 0;
  for (let i = 0; i < PARTS; i++) {
    const p = parts[Math.min(i, parts.length - 1)];
    sum += i < parts.length ? p.share : 0;
    cut.push(i >= parts.length - 1 ? 1 : sum);
    col.push(...rgb(p.color));
  }
  return { cut, col };
}

export function Bloom({ parts, bars, barX, barWidth, width, height, cx, cy, radius, dark, scroll, picked, finger, tapped, pull }: BloomProps) {
  const still = useReducedMotion();
  const focused = useIsFocused();
  const now = useMemo(() => table(parts), [parts]);
  const look = useSharedValue({ a: now, b: now });
  const turn = useSharedValue(1);
  const born = useSharedValue(still ? 1 : 0);
  const clock = useSharedValue(0);
  const calmAt = useSharedValue(6); // the light keeps moving until then, and rests when nobody has touched it for a while
  const press = useSharedValue(0);
  const last = useSharedValue({ x: 0, y: 0 });
  const choice = useSharedValue(-1); // stays while the choice fades out
  const chosen = useSharedValue(0);
  const ring = useSharedValue(9);
  // At rest nothing runs at all, and the screen may slow down with it.
  const [awake, setAwake] = useState(true);
  const resting = useSharedValue(false);

  useEffect(() => {
    born.value = still ? 1 : withTiming(1, { duration: 1500, easing: Easing.out(Easing.quad) });
  }, [born, still]);
  useEffect(() => {
    if (look.value.b === now) return;
    look.value = { a: look.value.b, b: now };
    turn.value = still ? 1 : 0;
    if (!still) turn.value = withTiming(1, { duration: 750, easing: Easing.inOut(Easing.quad) });
  }, [look, turn, now, still]);

  const loop = useFrameCallback(({ timeSincePreviousFrame }) => {
    'worklet';
    const dt = Math.min((timeSincePreviousFrame ?? 16) / 1000, 0.05);
    if (ring.value < 3) ring.value += dt;
    if (clock.value < calmAt.value) clock.value += dt * Math.min(1, (calmAt.value - clock.value) / 1.5 + 0.02);
    else if (ring.value >= 3 && !resting.value) { resting.value = true; scheduleOnRN(setAwake, false); }
  }, false);
  useEffect(() => { loop.setActive(awake && focused && !still); return () => loop.setActive(false); }, [loop, awake, focused, still]);

  const wake = () => { 'worklet'; calmAt.value = clock.value + 7; if (resting.value) { resting.value = false; scheduleOnRN(setAwake, true); } };
  useAnimatedReaction(() => finger.value, (f) => {
    press.value = withSpring(f.x < 0 || still ? 0 : 1, { duration: 380, dampingRatio: 0.8 });
    if (f.x >= 0) { last.value = f; wake(); }
  });
  useAnimatedReaction(() => picked.value, (to) => {
    if (to >= 0) choice.value = to;
    chosen.value = withSpring(to < 0 ? 0 : 1, { duration: 450, dampingRatio: 1 });
    wake();
  });
  useAnimatedReaction(() => tapped.value.n, (n, before) => { if (before !== null && n !== before && !still) ring.value = 0; });

  const widest = Math.max(...bars.map((b) => b.to - b.from), 0.0001);
  const fixed = useMemo(() => {
    const snap = (v: number) => PixelRatio.roundToNearestPixel(v);
    return {
      center: [snap(cx), snap(cy)], radius, pitch: snap(radius / 40), aa: 1 / PixelRatio.get(), dark: dark ? 1 : 0, area: [barX, barWidth, snap(BAR_HIGH / 3), widest],
      bars: Array.from({ length: BARS }, (_, i) => (bars[i] ? [snap(bars[i].y), bars[i].from, bars[i].to] : [-1, 0, 0])).flat(),
    };
  }, [cx, cy, radius, dark, barX, barWidth, widest, bars]);
  const uniforms = useDerivedValue(() => ({
    ...fixed, t: clock.value, born: born.value, turn: turn.value, drag: pull.value * 0.5,
    rise: still ? 0 : Math.max(0, Math.min(1, (scroll.value - 4) / (radius * 1.1))),
    sel: choice.value, selT: chosen.value,
    finger: [last.value.x - cx, last.value.y - cy, press.value], tap: [tapped.value.x - cx, tapped.value.y - cy, ring.value],
    cutA: look.value.a.cut, colA: look.value.a.col, cutB: look.value.b.cut, colB: look.value.b.col,
  }), [fixed, still, radius, cx, cy]);

  if (!effect) return null;
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0 }}>
      {/* Only where there can be pixels: the phone works for every point that is filled. */}
      <Canvas style={{ width, height }}>
        <Rect x={0} y={0} width={width} height={cy + radius * 1.15}><Shader source={effect} uniforms={uniforms} /></Rect>
        {bars.map((_, i) => <Rect key={i} x={barX} y={fixed.bars[i * 3]} width={barWidth} height={BAR_HIGH}><Shader source={effect} uniforms={uniforms} /></Rect>)}
      </Canvas>
    </View>
  );
}
