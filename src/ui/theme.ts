import { DarkTheme, DefaultTheme } from 'expo-router';
import type { SymbolView } from 'expo-symbols';
import type { ComponentProps } from 'react';
import { useColorScheme } from 'react-native';
import type { Category } from '../contract.ts';

// White or black, and nothing else: every colour on screen is a category, a kind of money, or trouble.
const light = {
  canvas: '#ffffff', paper: '#f2f2f5', ink: '#0c0c0e', onInk: '#ffffff', text2: '#46464d', text3: '#66666e', sign: '#9a9aa3',
  cell: 'rgba(12, 12, 14, 0.06)', rule: 'rgba(12, 12, 14, 0.07)', pressed: 'rgba(12, 12, 14, 0.05)', selected: 'rgba(12, 12, 14, 0.07)', edge: 'rgba(12, 12, 14, 0.14)',
  in: '#08794a', invested: '#4a3de0', warn: '#8a5200', high: '#f2a600', low: '#0ba360', fail: '#c02a2b',
};
const dark: typeof light = {
  canvas: '#000000', paper: '#1a1a1d', ink: '#f6f6f7', onInk: '#0c0c0e', text2: '#c3c3c9', text3: '#96969e', sign: '#6d6d75',
  cell: 'rgba(246, 246, 247, 0.09)', rule: 'rgba(246, 246, 247, 0.08)', pressed: 'rgba(246, 246, 247, 0.06)', selected: 'rgba(246, 246, 247, 0.1)', edge: 'rgba(246, 246, 247, 0.18)',
  in: '#35d98a', invested: '#a198ff', warn: '#ffbd59', high: '#ffbd59', low: '#35d98a', fail: '#ff7b77',
};
/** Inter, by weight. Light for large amounts, regular for reading, medium for names of things; nothing heavier. */
export const FONT = { light: 'Inter-Light', regular: 'Inter-Regular', medium: 'Inter-Medium' } as const;

export type Colors = typeof light;
/** Both, for showing the one that is not on. */
export const PALETTE = { light, dark };
export const useDark = () => useColorScheme() === 'dark';
export const useColors = (): Colors => (useDark() ? dark : light);

export function useNavTheme() {
  const c = useColors();
  const base = c === dark ? DarkTheme : DefaultTheme;
  return { ...base, colors: { ...base.colors, primary: c.ink, background: c.canvas, card: c.canvas, text: c.ink, border: c.rule } };
}

/** SF Symbol on the iPhone; the Material name is only for checking on a PC. */
export type IconName = Exclude<ComponentProps<typeof SymbolView>['name'], string>;
const icon = (ios: IconName['ios'], web: IconName['web']): IconName => ({ ios, web, android: web });

export const ICONS = {
  add: icon('plus', 'add'), back: icon('chevron.left', 'chevron_left'), next: icon('chevron.right', 'chevron_right'), close: icon('xmark', 'close'),
  menu: icon('chevron.down', 'keyboard_arrow_down'), check: icon('checkmark', 'check'), search: icon('magnifyingglass', 'search'), settings: icon('gearshape.fill', 'settings'),
  warn: icon('exclamationmark.triangle.fill', 'warning'), offline: icon('wifi.slash', 'wifi_off'), lock: icon('lock.fill', 'lock'), file: icon('doc.text.fill', 'description'),
  home: icon('circle.hexagongrid.fill', 'home'), dashboard: icon('square.grid.2x2.fill', 'dashboard'), spending: icon('chart.bar.fill', 'bar_chart'), invest: icon('chart.line.uptrend.xyaxis', 'trending_up'), activity: icon('list.bullet', 'list'),
  up: icon('arrow.up', 'arrow_upward'), down: icon('arrow.down', 'arrow_downward'), apart: icon('arrow.up.arrow.down', 'swap_vert'),
  in: icon('arrow.down.left', 'south_west'), out: icon('arrow.up.right', 'north_east'), moved: icon('arrow.left.arrow.right', 'swap_horiz'), repeat: icon('repeat', 'repeat'), more: icon('ellipsis', 'more_horiz'),
  bank: icon('building.columns.fill', 'account_balance'), phone: icon('iphone', 'smartphone'), cloud: icon('cloud.fill', 'cloud'), link: icon('link', 'link'), export: icon('square.and.arrow.up', 'ios_share'), trash: icon('trash.fill', 'delete'),
  person: icon('person.crop.circle.fill', 'account_circle'), leave: icon('rectangle.portrait.and.arrow.right', 'logout'), show: icon('eye', 'visibility'), hide: icon('eye.slash', 'visibility_off'),
} satisfies Record<string, IconName>;

type Look = { icon: IconName; light: string; dark: string };
const look = (i: IconName, l: string, d: string): Look => ({ icon: i, light: l, dark: d });
/** A category keeps its colour everywhere. Colour is never alone: a name or its symbol is always beside it. */
const CATEGORY: Record<Category, Look> = {
  Food: look(icon('fork.knife', 'restaurant'), '#f47230', '#ff7f42'),
  Groceries: look(icon('basket.fill', 'shopping_basket'), '#79b524', '#9ddc45'),
  Travel: look(icon('tram.fill', 'directions_transit'), '#2f5bea', '#5f86ff'),
  Fuel: look(icon('fuelpump.fill', 'local_gas_station'), '#f2a600', '#ffc53d'),
  Healthcare: look(icon('cross.case.fill', 'medical_services'), '#ec4647', '#ff6667'),
  Shopping: look(icon('bag.fill', 'shopping_bag'), '#ea5a9d', '#ff79b8'),
  Home: look(icon('lamp.floor.fill', 'chair'), '#5a7110', '#98a829'),
  Bills: look(icon('bolt.fill', 'bolt'), '#1a9fe0', '#46c3ff'),
  Rent: look(icon('house.fill', 'home'), '#00a88c', '#1fd1b2'),
  Subscriptions: look(icon('play.rectangle.fill', 'subscriptions'), '#d420cf', '#ff5cf8'),
  'Personal care': look(icon('scissors', 'content_cut'), '#c97f84', '#fddfcb'),
  Entertainment: look(icon('ticket.fill', 'confirmation_number'), '#9d4fe3', '#c286ff'),
  Education: look(icon('book.fill', 'menu_book'), '#a5673d', '#d09566'),
  Gifts: look(icon('gift.fill', 'redeem'), '#a3095f', '#f0288f'),
  People: look(icon('person.2.fill', 'group'), '#10b3c4', '#74f4f8'),
  Insurance: look(icon('umbrella.fill', 'umbrella'), '#48699c', '#87aae3'),
  Loans: look(icon('percent', 'percent'), '#6c2a05', '#a8643a'),
  Taxes: look(icon('indianrupeesign.circle.fill', 'currency_rupee'), '#0c524d', '#109a86'),
  Charges: look(icon('exclamationmark.circle.fill', 'error'), '#bb1600', '#d84a1c'),
  'Card bills': look(icon('creditcard.fill', 'credit_card'), '#a25590', '#dcaede'),
  Investments: look(icon('chart.line.uptrend.xyaxis', 'trending_up'), '#5548f0', '#8f85ff'),
  Cash: look(icon('banknote.fill', 'payments'), '#c9b400', '#eadf55'),
  Transfers: look(icon('arrow.left.arrow.right', 'swap_horiz'), '#85858f', '#9a9aa4'),
  Income: look(icon('arrow.down.left', 'south_west'), '#0ba360', '#35d98a'),
  Other: look(icon('circle.grid.2x2.fill', 'apps'), '#b0b0ba', '#6b6b75'),
};
export const categoryIcon = (category: Category) => CATEGORY[category].icon;
/** The colour of each category in the current mode. */
export function useTints(): (category: Category) => string {
  const mode = useDark() ? 'dark' : 'light';
  return (category) => CATEGORY[category][mode];
}
/** `#rrggbb` at an opacity. */
export const fade = (hex: string, opacity: number) => hex + Math.round(opacity * 255).toString(16).padStart(2, '0');
