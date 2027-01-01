import { DarkTheme, DefaultTheme } from 'expo-router';
import type { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { useColorScheme } from 'react-native';

// Quartz: one ink on paper. Everything quieter is that ink at a fixed opacity.
const scheme = (ink: string, frame: number, rest: { ink: string; paper: string; card: string; canvas: string; warn: string; fail: string; failLine: string }) => {
  const at = (opacity: number) => `rgba(${ink}, ${opacity})`;
  return { ...rest, text2: at(0.8), text3: at(0.66), cell: at(0.07), rule: at(0.08), pressed: at(0.08), selected: at(0.09), edge: at(0.16), frame: at(frame) };
};
const light = scheme('16, 22, 33', 0.14, { ink: '#101621', paper: '#fefeff', card: '#eff1f3', canvas: '#fbfcfd', warn: '#855412', fail: '#b72728', failLine: '#ec1627' });
const dark = scheme('240, 244, 247', 0.2, { ink: '#f0f4f7', paper: '#0f131a', card: '#191e27', canvas: '#080b11', warn: '#f5ad5a', fail: '#fe8b82', failLine: '#f94341' });

export const useColors = () => (useColorScheme() === 'dark' ? dark : light);

export function useNavTheme() {
  const c = useColors();
  const base = c === dark ? DarkTheme : DefaultTheme;
  return { ...base, colors: { ...base.colors, primary: c.ink, background: c.canvas, card: c.canvas, text: c.ink, border: c.rule } };
}

/** SF Symbol on the iPhone; the Material name is only for checking on a PC. */
export type IconName = Exclude<ComponentProps<typeof SymbolView>['name'], string>;
const icon = (ios: IconName['ios'], web: IconName['web']): IconName => ({ ios, web, android: web });

export const ICONS = {
  add: icon('plus', 'add'), back: icon('chevron.left', 'chevron_left'), next: icon('chevron.right', 'chevron_right'),
  menu: icon('chevron.down', 'keyboard_arrow_down'), check: icon('checkmark', 'check'),
  warn: icon('exclamationmark.triangle', 'warning'), offline: icon('wifi.slash', 'wifi_off'), lock: icon('lock', 'lock'),
} satisfies Record<string, IconName>;
