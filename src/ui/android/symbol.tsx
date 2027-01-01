import { SymbolView } from 'expo-symbols';
import type { ColorValue } from 'react-native';
import type { IconName } from '../theme.ts';

export function Symbol({ name, size, color }: { name: IconName; size: number; color: ColorValue }) {
  return <SymbolView name={name} size={size} tintColor={color} />;
}
