// What the iPhone brings along: glass, its symbols, sheets, switch, spinner, dialogs and the give of a list at its end.
// Android has none of it or its own kind, so there the same is drawn by hand: system.android.tsx exports the same names.
import { GlassView, isLiquidGlassAvailable } from 'expo-glass-effect';
import { SymbolView } from 'expo-symbols';
import type { PropsWithChildren } from 'react';
import { Modal, View, type ColorValue, type ViewStyle } from 'react-native';
import { useColors, type IconName } from './theme.ts';

export { ActivityIndicator as Spinner, Alert, FlatList as List, RefreshControl as Refresh, ScrollView as Scroll, Switch as Toggle } from 'react-native';

/** Liquid Glass where the iPhone has it, a quiet grey where it does not. */
const glass = isLiquidGlassAvailable();
export function Glass({ children, style }: PropsWithChildren<{ style: ViewStyle }>) {
  const c = useColors();
  return glass ? <GlassView isInteractive style={style}>{children}</GlassView> : <View style={[style, { backgroundColor: c.paper }]}>{children}</View>;
}
/** How a glass button answers a finger. Glass has the iPhone's own give, so nothing is added to it. */
export const GIVE = glass ? { sink: 1, dim: 1 } : { sink: 0.9, dim: 0.7 };

export const Symbol = ({ name, size, color }: { name: IconName; size: number; color: ColorValue }) => <SymbolView name={name} size={size} tintColor={color} />;

/** A card that slides up over the screen and is swiped away. Render it only while open. `locked`: not by a swipe. */
export function Sheet({ onClose, locked, children }: PropsWithChildren<{ onClose: () => void; locked?: boolean }>) {
  const c = useColors();
  return (
    <Modal animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose} allowSwipeDismissal={!locked}>
      <View style={{ flex: 1, backgroundColor: c.canvas }}>{children}</View>
    </Modal>
  );
}
/** The same for a route: its options, and what its content goes into. */
export const ROUTE_SHEET = { presentation: 'modal' } as const;
export const RouteSheet = ({ children }: PropsWithChildren<{ onClose?: () => void; locked?: boolean }>) => children;
/** What lies between the top of the screen and a sheet, for keeping its fields above the keyboard. */
export const useSheetTop = () => 0;
/** Holds the app. What is drawn over all of it goes in here. */
export const Stage = ({ children }: PropsWithChildren) => children;

/** What a text calls the phone. */
export const PHONE: string = 'iPhone';
/** Added to the options of every stack. The bar and the way a screen comes in are iOS's own. */
export const STACK = {};

/** Room that iOS leaves by itself: under the clock on a screen without a bar, and over the tab bar. */
export const useClockRoom = () => 0;
export const TABS_ROOM = 0;
