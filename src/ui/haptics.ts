import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

// The only moments the phone answers the finger. Scrolling, pulling to refresh and moving between screens stay silent.
const on = (play: () => Promise<void>) => () => { if (Platform.OS === 'ios') void play(); };

/** Another one is picked: a category, a month, a column of a chart. */
export const tick = on(Haptics.selectionAsync);
/** Something lands: the app, once it is unlocked. */
export const soft = on(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft));
/** An import is saved. */
export const success = on(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success));
/** A statement does not add up. */
export const warning = on(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning));
