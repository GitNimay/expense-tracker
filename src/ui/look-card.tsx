import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { Look } from '../local.ts';
import { T, Press } from './kit.tsx';
import { PALETTE, useColors } from './theme.ts';

const WIDE = 78, HIGH = 112, PITCH = 4, CELLS = 11;
/** Home's pixels, small: a disc of three parts, each one path of squares. */
const RINGS = [0, 0.56, 0.84].map((from, i, all) => {
  let d = '';
  for (let x = 0; x < CELLS; x++) for (let y = 0; y < CELLS; y++) {
    const away = Math.hypot(x - 5, y - 5) / 5.4;
    if (away >= from && away < (all[i + 1] ?? 1.01)) d += `M${x * PITCH} ${y * PITCH}h3v3h-3z`;
  }
  return d;
});
const TINTS = { light: ['#00a88c', '#c9b400', '#ea5a9d'], dark: ['#1fd1b2', '#eadf55', '#ff79b8'] };

function Mini({ mode }: { mode: 'light' | 'dark' }) {
  const c = PALETTE[mode];
  return (
    <View style={{ width: WIDE, height: HIGH, backgroundColor: c.canvas, alignItems: 'center', paddingTop: 15 }}>
      <Svg width={CELLS * PITCH - 1} height={CELLS * PITCH - 1}>{RINGS.map((d, i) => <Path key={i} d={d} fill={TINTS[mode][i]} />)}</Svg>
      <View style={{ width: 30, height: 5, borderRadius: 2.5, marginTop: 10, backgroundColor: c.ink }} />
      {[0, 1].map((i) => <View key={i} style={{ width: 50, height: 3, borderRadius: 1.5, marginTop: i ? 6 : 11, backgroundColor: c.edge }} />)}
    </View>
  );
}

/** What the app will look like, as iOS itself asks it. For `auto` it is half one and half the other. */
export function LookCard({ look, label, on, onPick }: { look: Look; label: string; on: boolean; onPick: () => void }) {
  const c = useColors();
  return (
    <Press accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={label} onPress={onPick} style={{ alignItems: 'center', gap: 10 }}>
      <View style={{ padding: 3, borderRadius: 21, borderWidth: 2, borderColor: on ? c.ink : 'transparent' }}>
        <View style={{ width: WIDE, height: HIGH, borderRadius: 16, overflow: 'hidden' }}>
          <Mini mode={look === 'dark' ? 'dark' : 'light'} />
          {look === 'auto' && (
            <View style={{ position: 'absolute', top: 0, left: WIDE / 2, width: WIDE / 2, height: HIGH, overflow: 'hidden' }}>
              <View style={{ marginLeft: -WIDE / 2, width: WIDE }}><Mini mode="dark" /></View>
            </View>
          )}
          <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 16, borderWidth: 1, borderColor: c.edge }} />
        </View>
      </View>
      <T v="small" color={on ? c.ink : c.text3}>{label}</T>
    </Press>
  );
}
