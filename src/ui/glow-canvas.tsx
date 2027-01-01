// The one light in the app: colour that flows along the rounded edge of the screen and bleeds inward. It is a single
// shader, so it costs the phone one rectangle per frame, and nothing at all once it is unmounted.
import { Canvas, Fill, Shader, Skia, type SkRuntimeEffect } from '@shopify/react-native-skia';
import { useWindowDimensions } from 'react-native';
import { useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { useDark } from './theme.ts';

export type GlowProps = {
  /** How much light there is, 0 to 1. */ level: SharedValue<number>;
  /** 0 to 1: the light gathers along the bottom edge, goes up the screen once, and is gone. */ sweep: SharedValue<number>;
  /** The light lies along the bottom edge only. */ low?: boolean;
  /** The screen is blank ahead of the sweep, which uncovers what is under it. */ veil?: boolean;
};

const SOURCE = `
uniform float2 size;
uniform float time;
uniform float level;
uniform float sweep;
uniform float low;
uniform float veil;
uniform float dark;

const float CORNER = 55.0;

// How much each light counts at a place: lights stand around the screen and lean in and out of it.
float pull(float2 q, float angle, float lean) {
  return exp(2.7 * dot(q, float2(cos(angle), sin(angle))) + lean);
}
float hash(float2 p) {
  float3 h = fract(float3(p.xyx) * 0.1031);
  h += dot(h, h.yzx + 33.33);
  return fract((h.x + h.y) * h.z);
}

half4 main(float2 xy) {
  float2 half_ = size * 0.5;
  float2 p = (xy - half_) / half_; // -1 to 1 on both axes
  float t = time;

  // Two passes of slow waves bend the space the colours live in.
  float2 q = p;
  q += 0.28 * float2(sin(q.y * 2.3 + t * 0.53), sin(q.x * 2.1 - t * 0.47));
  q += 0.16 * float2(sin(q.y * 4.1 - t * 0.71 + 1.7), sin(q.x * 3.7 + t * 0.61 + 4.2));

  float turn = t * 0.42;
  float a = pull(q, turn, 0.5 * sin(t * 0.50));
  float b = pull(q, turn + 1.15, 0.5 * sin(t * 0.43 + 1.3));
  float c = pull(q, turn + 2.35, 0.5 * sin(t * 0.57 + 2.6));
  float d = pull(q, turn + 3.45, 0.5 * sin(t * 0.47 + 3.9) - 0.15);
  float e = pull(q, turn + 4.85, 0.5 * sin(t * 0.53 + 5.2));
  float3 onBlack = float3(0.05, 0.22, 1.0) * a + float3(0.34, 0.10, 1.0) * b + float3(1.0, 0.10, 0.46) * c + float3(1.0, 0.27, 0.10) * d + float3(0.66, 0.16, 0.95) * e;
  float3 onWhite = float3(0.06, 0.38, 1.0) * a + float3(0.36, 0.18, 1.0) * b + float3(1.0, 0.12, 0.46) * c + float3(1.0, 0.42, 0.06) * d + float3(0.74, 0.22, 1.0) * e;
  float3 color = mix(onWhite, onBlack, dark) / (a + b + c + d + e);

  float gather = smoothstep(0.0, 0.26, sweep);
  float gone = smoothstep(0.42, 0.95, sweep);

  // Distance to the display's edge, with Apple's softer corners. Beyond the corner it stays nought, so a phone with a smaller radius shows no gap.
  float2 k = abs(xy - half_) - half_ + CORNER;
  float2 m = max(k, 0.0) / CORNER;
  float corner = pow(pow(m.x, 2.5) + pow(m.y, 2.5), 0.4) * CORNER;
  float edge = max(0.0, CORNER - corner - min(max(k.x, k.y), 0.0));

  // Two heads of light travel around the edge in opposite directions; between them it is dimmer and thinner.
  float2 n = p / (0.35 + length(p));
  float heads = 0.5 + 0.5 * sin(dot(n, float2(cos(t * 0.9), sin(t * 0.9))) * 2.2 + 0.6 * sin(t * 0.37));
  heads = 0.62 * heads + 0.38 * (0.5 + 0.5 * dot(n, float2(cos(-t * 0.55 + 2.0), sin(-t * 0.55 + 2.0))));
  heads = mix(heads * heads, 1.0, 0.8 * gather);
  float breath = 0.88 + 0.12 * sin(t * 1.3);

  float down = smoothstep(-0.25, 1.0, p.y); // 1 along the bottom edge
  down *= down;
  float bottom = max(low, gather);
  float along = mix(1.0, down * 1.25, bottom);

  // The bleed is a sum over the four sides, so no crease shows where two of them meet.
  float reach = mix(9.0 + 30.0 * heads, 16.0, gather * (1.0 - low)) * breath;
  float rise = (size.y * 0.15) * (0.75 + 0.35 * sin(p.x * 2.2 + t * 0.9) + 0.2 * sin(p.x * 4.3 - t * 1.2)) * breath;
  float sides = exp(-xy.x / reach) + exp(-(size.x - xy.x) / reach) + exp(-xy.y / reach);
  float floor_ = exp(-(size.y - xy.y) / mix(reach, max(rise, 30.0), low));
  float bleed = (sides * (1.0 - 0.75 * low) + floor_) * along;
  float rim = exp(-edge / 3.2) * (0.35 + 0.65 * heads) * along + exp(-edge / 11.0) * 0.5 * heads * along;
  rim *= 1.0 + 0.5 * gather;

  float light = (0.36 * bleed * (0.25 + 1.0 * heads) + 0.62 * rim) * (1.0 - gone);

  // The sweep: a low dome of light going up. Above it nothing is uncovered yet, below it everything is.
  float go = clamp((sweep - 0.18) / 0.72, 0.0, 1.0);
  go = go * go * (3.0 - 2.0 * go);
  float front = size.y * (1.16 - 1.5 * go) + 90.0 * p.x * p.x + 16.0 * sin(p.x * 3.1 + t * 1.7);
  float past = xy.y - front;
  float span = past < 0.0 ? size.y * 0.062 : size.y * 0.125;
  float band = exp(-past * past / (2.0 * span * span)) * smoothstep(0.16, 0.34, sweep) * (1.0 - smoothstep(0.66, 0.98, sweep));
  light += band * mix(0.72, 0.5, dark);

  light *= level;
  float grain = hash(xy * 3.0 + fract(t) * 61.0) - 0.5;

  float3 rgb;
  float alpha;
  if (dark > 0.5) {
    float3 glow = color * light * 1.5 + float3(0.9, 0.92, 1.0) * level * 0.30 * (rim * rim * (1.0 - gone) * 0.3 + band * band * 0.12);
    rgb = sqrt(1.0 - exp(-glow * 1.25)); // rolls off like film instead of clipping
    rgb *= 1.0 + grain * 0.04;
    alpha = clamp(max(rgb.r, max(rgb.g, rgb.b)), 0.0, 1.0);
  } else {
    alpha = 1.0 - exp(-light * 2.2);
    alpha = clamp(alpha * (1.0 + grain * 0.04), 0.0, 1.0);
    rgb = sqrt(color) * alpha;
  }
  rgb += grain / 255.0;
  rgb = clamp(rgb, 0.0, alpha);

  float cover = veil * (1.0 - smoothstep(-size.y * 0.01, size.y * 0.12, past));
  float3 page = float3(1.0 - dark);
  return half4(half3(rgb + page * cover * (1.0 - alpha)), half(alpha + cover * (1.0 - alpha)));
}`;

// Without the shader there is simply no light; nothing may depend on it.
let effect: SkRuntimeEffect | null = null;
try {
  effect = Skia.RuntimeEffect.Make(SOURCE);
} catch {}

export function Glow(props: GlowProps) {
  return effect ? <Light {...props} source={effect} /> : null;
}

function Light({ level, sweep, low, veil, source }: GlowProps & { source: SkRuntimeEffect }) {
  const { width, height } = useWindowDimensions();
  const dark = useDark() ? 1 : 0;
  const still = useReducedMotion();
  const time = useSharedValue(5); // a good moment to stand still at
  useFrameCallback(({ timeSincePreviousFrame }) => {
    time.value += Math.min(timeSincePreviousFrame ?? 16, 50) / 1000;
  }, !still);
  const uniforms = useDerivedValue(() => ({
    size: [width, height], time: time.value, level: level.value, sweep: sweep.value, low: low ? 1 : 0, veil: veil ? 1 : 0, dark,
  }));
  return (
    <Canvas pointerEvents="none" style={{ position: 'absolute', left: 0, bottom: 0, width, height }}>
      <Fill><Shader source={source} uniforms={uniforms} /></Fill>
    </Canvas>
  );
}
