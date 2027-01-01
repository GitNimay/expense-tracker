import * as Haptics from 'expo-haptics';
import { Platform } from 'react-native';

// The only moments the phone answers the finger. Scrolling, pulling to refresh and moving between screens stay silent.
// Android has names of its own for them, and plays those as its owner has set touch feedback, without asking to vibrate.
const { AndroidHaptics: A } = Haptics;
const on = (ios: () => Promise<void>, android: Haptics.AndroidHaptics) => () => {
  if (Platform.OS === 'ios') void ios();
  if (Platform.OS === 'android') void Haptics.performAndroidHapticsAsync(android).catch(() => {});
};

/** Another one is picked: a category, a month, a column of a chart. */
export const tick = on(Haptics.selectionAsync, A.Clock_Tick);
/** Something lands: the app, once it is unlocked. */
export const soft = on(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Soft), A.Context_Click);
/** An import is saved. */
export const success = on(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success), A.Confirm);
/** A statement does not add up. */
export const warning = on(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning), A.Reject);
