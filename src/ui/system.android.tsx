// See system.tsx: the same names, drawn.
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export { Alert } from './android/alert.tsx';
export { STACK } from './android/bar.tsx';
export { GIVE, Glass, Spinner, Toggle } from './android/controls.tsx';
export { List, Refresh, Scroll } from './android/scroll.tsx';
export { ROUTE_SHEET, RouteSheet, Sheet, Stage, useSheetTop } from './android/stage.tsx';
export { Symbol } from './android/symbol.tsx';

export const PHONE = 'phone';
export const useClockRoom = () => useSafeAreaInsets().top;
/** The capsule, and the gap under it. */
export const TABS_ROOM = 83;
