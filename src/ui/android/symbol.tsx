import type { ColorValue } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { IconName } from '../theme.ts';
import { DRAWINGS, SCALE } from './icons.ts';

export function Pictogram({ name, size, color }: { name: IconName; size: number; color: ColorValue }) {
  const side = 256 / (SCALE[name.ios as string] ?? 1), from = (256 - side) / 2;
  return <Svg width={size} height={size} viewBox={`${from} ${from} ${side} ${side}`}><Path d={DRAWINGS[name.ios as string]} fill={color} /></Svg>;
}
