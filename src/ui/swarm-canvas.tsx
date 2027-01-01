/* eslint-disable react-hooks/immutability -- shared values are made to be written */
// A month as a living swarm of dots. Every dot is a few rupees and has two homes: its place in the bloom, and its place
// in the strip beside its category's name. It is never animated from A to B; it is pulled by a spring towards whichever
// home it has now, so scrolling, picking, swiping and touching can interrupt each other at any moment.
import { Canvas, Picture, Skia, type SkPaint } from '@shopify/react-native-skia';
import * as Haptics from 'expo-haptics';
import { useEffect, useMemo, useRef } from 'react';
import { Platform, View } from 'react-native';
import { useAnimatedReaction, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

export type Cluster = { key: string; color: string; count: number };
/** Where a category's strip of dots starts, and how many dots of other categories already lie in it. */
export type Strip = { x: number; y: number; after: number; /** Strip number, for the order they fill in. */ line: number };
export type SwarmProps = {
  clusters: Cluster[]; /** One per cluster, or none until the rows are measured. */ strips: Strip[]; /** Dots stacked in a strip, and the space each takes. */ high: number; cell: number;
  width: number; height: number; /** Centre and radius of the bloom. */ cx: number; cy: number; radius: number;
  scroll: SharedValue<number>; /** Index of the picked cluster, or -1. */ picked: SharedValue<number>;
  /** The finger on the bloom; x is negative when there is none. */ finger: SharedValue<{ x: number; y: number }>; /** Sideways pull of a swipe. */ pull: SharedValue<number>;
};

const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** Scroll at which the first strip starts to fill, how much later each next one does, and how long one takes. */
const START = 10, LATER = 26, POUR = 46;
const REACH = 76; // how far from the finger dots give way
const click = () => { if (Platform.OS === 'ios') void Haptics.selectionAsync(); };

/** Places that do not change until the data does. */
function plan({ clusters, strips, high, cell, cx, cy, radius }: SwarmProps) {
  const total = clusters.reduce((n, c) => n + c.count, 0);
  const gap = Math.min(radius / (Math.sqrt(total) + 0.66), 13);
  const out = { n: total, gap, cell, bx: [] as number[], by: [] as number[], sx: [] as number[], sy: [] as number[], flip: [] as number[], group: [] as number[], stiff: [] as number[] };
  let i = 0;
  clusters.forEach((c, g) => {
    for (let k = 0; k < c.count; k++, i++) {
      const r = gap * Math.sqrt(i + 0.5);
      out.bx.push(cx + r * Math.cos(i * GOLDEN));
      out.by.push(cy + r * Math.sin(i * GOLDEN));
      const s = strips[g];
      out.sx.push(s ? s.x + (Math.floor((k + s.after) / high) + 0.5) * cell : 0);
      out.sy.push(s ? s.y + (((k + s.after) % high) + 0.5) * cell : 0);
      out.flip.push(s ? START + s.line * LATER + (k / c.count) * POUR : Infinity);
      out.group.push(g);
      out.stiff.push(70 + ((i * 7919) % 97) * 0.9); // a little different each, so they travel as a swarm and not as a block
    }
  });
  return out;
}

export function Swarm(props: SwarmProps) {
  const { clusters, strips, high, cell, width, height, cx, cy, radius, scroll, picked, finger, pull } = props;
  const still = useReducedMotion();
  const places = useMemo(() => plan(props), [clusters, strips, high, cell, cx, cy, radius]); // eslint-disable-line react-hooks/exhaustive-deps -- the rest of the props move every frame
  const paints = useMemo(() => clusters.map((c) => { const p = Skia.Paint(); p.setAntiAlias(true); p.setColor(Skia.Color(c.color)); return p; }), [clusters]);

  const goal = useSharedValue(places);
  const ink = useSharedValue<SkPaint[]>(paints);
  const body = useSharedValue({ x: [] as number[], y: [] as number[], vx: [] as number[], vy: [] as number[], r: [] as number[] });
  const frame = useSharedValue(0);
  const calm = useSharedValue(0); // frames in a row without movement
  const landed = useSharedValue(0);

  // Nothing is drawn while nothing moves, so a screen left open costs no battery.
  const motor = useRef<{ setActive: (on: boolean) => void } | null>(null);
  const run = (on: boolean) => motor.current?.setActive(on);

  const loop = useFrameCallback(({ timeSincePreviousFrame }) => {
    'worklet';
    const g = goal.value, b = body.value;
    const dt = Math.min((timeSincePreviousFrame ?? 16) / 1000, 1 / 40);
    const s = scroll.value, chosen = picked.value, f = finger.value, drag = pull.value;
    let moving = 0;
    for (let i = 0; i < g.n; i++) {
      if (b.x[i] === undefined) { b.x[i] = cx; b.y[i] = cy; b.vx[i] = 0; b.vy[i] = 0; b.r[i] = 0; } // new dots are born in the heart of the bloom
      const home = s < g.flip[i];
      const mine = chosen < 0 || chosen === g.group[i];
      let tx = g.sx[i], ty = g.sy[i], tr = g.cell * 0.37;
      if (home) {
        // Picked dots lean in a little and the others step back and shrink.
        const spread = chosen < 0 ? 1 : mine ? 0.94 : 1.07;
        tx = cx + (g.bx[i] - cx) * spread + drag * 0.55;
        ty = cy + (g.by[i] - cy) * spread;
        tr = g.gap * (mine ? 0.66 : 0.2);
      }
      if (still) { b.x[i] = tx; b.y[i] = ty; b.r[i] = tr; continue; }
      const k = g.stiff[i];
      let ax = (tx - b.x[i]) * k - b.vx[i] * 1.45 * Math.sqrt(k), ay = (ty - b.y[i]) * k - b.vy[i] * 1.45 * Math.sqrt(k);
      if (home && f.x >= 0) {
        const dx = b.x[i] - f.x, dy = b.y[i] - f.y, d = Math.sqrt(dx * dx + dy * dy) + 0.01;
        if (d < REACH) { const push = (1 - d / REACH) * 5200; ax += (dx / d) * push; ay += (dy / d) * push; }
      }
      b.vx[i] += ax * dt; b.vy[i] += ay * dt;
      b.x[i] += b.vx[i] * dt; b.y[i] += b.vy[i] * dt;
      b.r[i] += (tr - b.r[i]) * Math.min(1, dt * 11);
      moving = Math.max(moving, Math.abs(b.vx[i]) + Math.abs(b.vy[i]), Math.abs(tr - b.r[i]) * 20);
    }
    // The dots of a shorter month go back to where they were born.
    for (let i = g.n; i < b.x.length; i++) { b.x[i] += (cx - b.x[i]) * dt * 5; b.y[i] += (cy - b.y[i]) * dt * 5; b.r[i] *= 1 - Math.min(1, dt * 7); if (b.r[i] > 0.05) moving = 9; }
    frame.value++;
    calm.value = moving < 1.2 && f.x < 0 ? calm.value + 1 : 0;
    if (calm.value > 12 || still) scheduleOnRN(run, false);
  }, true);

  useEffect(() => {
    goal.value = places;
    ink.value = paints;
    calm.value = 0;
    motor.current = loop;
    run(true);
  }, [places, paints]); // eslint-disable-line react-hooks/exhaustive-deps -- only new data

  useAnimatedReaction(() => [Math.round(Math.min(scroll.value, START + LATER * 8 + POUR)), picked.value, finger.value.x, pull.value].join(), (now, before) => {
    if (before === null || now === before) return;
    calm.value = 0;
    scheduleOnRN(run, true);
  });
  // One tick of the finger as each strip starts to fill.
  useAnimatedReaction(() => Math.max(0, Math.min((strips.at(-1)?.line ?? -1) + 1, Math.floor((scroll.value - START) / LATER) + 1)), (now, before) => {
    if (before !== null && now !== before) { landed.value = now; scheduleOnRN(click); }
  });

  const picture = useDerivedValue(() => {
    void frame.value; // redraws once per step
    const recorder = Skia.PictureRecorder();
    const canvas = recorder.beginRecording(Skia.XYWHRect(0, 0, width, height));
    const b = body.value, g = goal.value, colors = ink.value;
    for (let i = 0; i < b.x.length; i++) if (b.r[i] > 0.05) canvas.drawCircle(b.x[i], b.y[i], b.r[i], colors[Math.min(g.group[i] ?? 0, colors.length - 1)]);
    return recorder.finishRecordingAsPicture();
  });
  return <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0 }}><Canvas style={{ width, height }}><Picture picture={picture} /></Canvas></View>;
}
