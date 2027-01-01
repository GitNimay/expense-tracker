// A reminder on the last day of every month. iOS can repeat "the 31st" but not "the last day", so the coming year is
// scheduled date by date and topped up whenever the app is open. Local only: nothing here asks for a push token.
// Android forgets its alarms at a restart; expo-notifications sets them again.
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState, Linking, Platform } from 'react-native';
import type { Snapshot } from '../contract.ts';
import '../local.ts'; // localStorage, kept out of backups
import { monthEnds, REMINDER_HOUR } from '../month-ends.ts';
import { confirm } from './lock.tsx';

const KEY = 'reminder';
const MONTHS = 12; // iOS keeps at most 64
const android = Platform.OS === 'android';
/** Android shows nothing without a channel, and its name in the phone's own settings. */
const CHANNEL = 'month-end';
const channel = async () => {
  // eslint-disable-next-line import/namespace -- it is there, in a file the rule cannot read
  if (android) await Notifications.setNotificationChannelAsync(CHANNEL, { name: 'Month end', importance: Notifications.AndroidImportance.DEFAULT });
};
const wanted = () => localStorage.getItem(KEY) !== null;

let state = { on: false, denied: false };
const watching = new Set<() => void>();
const show = (next: typeof state) => {
  state = next;
  watching.forEach((tell) => tell());
};
const watch = (tell: () => void) => {
  watching.add(tell);
  return () => { watching.delete(tell); };
};

/** Last day a statement covers; that month's end needs no reminder. */
let covered = '';

async function topUp() {
  const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  show({ on: wanted() && granted, denied: !granted && !canAskAgain });
  // What is scheduled belongs to whoever asked for it: signing out forgets `reminder` (local.ts), and this does the rest.
  if (!wanted()) await Notifications.cancelAllScheduledNotificationsAsync();
  if (!state.on) return;
  await channel();
  for (const date of monthEnds(new Date(), MONTHS)) {
    const identifier = `month-end-${date}`; // the same one replaces itself, so nothing comes twice
    if (date <= covered) {
      await Notifications.cancelScheduledNotificationAsync(identifier);
      continue;
    }
    const [year, month, day] = date.split('-').map(Number);
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { title: "Month's end", body: "Add this month's statement." }, // read by anyone who sees the lock screen
      // Date parts without a time zone: 7 pm on the phone's clock. A DATE trigger only counts seconds from now.
      trigger: android
        // Android knows only moments. ponytail: in another time zone it comes at home's 7 pm until the app is opened there.
        // It may come some minutes late: on the dot would need a permission that is meant for alarm clocks.
        ? { type: Notifications.SchedulableTriggerInputTypes.DATE, date: new Date(year, month - 1, day, REMINDER_HOUR), channelId: CHANNEL }
        : { type: Notifications.SchedulableTriggerInputTypes.CALENDAR, year, month, day, hour: REMINDER_HOUR, minute: 0 },
    });
  }
}

// One at a time: switching off must not overtake a top-up that is still adding.
let last: Promise<unknown> = Promise.resolve();
const inTurn = (work: () => Promise<void>) => {
  const done = last.then(work);
  last = done.catch(() => {});
  return done;
};

/** Never throws: if something fails, the switch goes back to what is true. */
export async function setReminder(on: boolean) {
  show({ ...state, on });
  try {
    if (!on) {
      localStorage.removeItem(KEY);
      return await inTurn(Notifications.cancelAllScheduledNotificationsAsync);
    }
    let permission = await Notifications.getPermissionsAsync();
    if (!permission.granted && !permission.canAskAgain) {
      confirm('Notifications are off', 'Allow them for this app in Settings.', 'Open Settings', () => {
        localStorage.setItem(KEY, '1'); // takes effect on the way back, if they were allowed
        void Linking.openSettings();
      }, false);
    } else {
      await channel(); // Android asks only once there is one
      if (!permission.granted) permission = await Notifications.requestPermissionsAsync({ ios: { allowAlert: true, allowSound: true } });
      if (permission.granted) localStorage.setItem(KEY, '1');
    }
    await inTurn(topUp);
  } catch {
    if (on) localStorage.removeItem(KEY);
    show({ ...state, on: false });
  }
}

/** `on` is what will really happen: false while the phone refuses notifications, which `denied` tells. */
export const useReminder = () => ({ ...useSyncExternalStore(watch, () => state), set: setReminder });

/** Runs behind the lock: tops the reminders up, and follows a tapped one to the import screen. */
export function useMonthEndReminder(signedIn: boolean | undefined, snapshot: Snapshot | null) {
  const through = snapshot?.imports.reduce((max, i) => (i.periodEnd > max ? i.periodEnd : max), '');
  const tapped = Notifications.useLastNotificationResponse(); // kept until it is cleared, also while the app is locked
  const [active, setActive] = useState(false);

  useEffect(() => {
    const update = () => setActive(AppState.currentState === 'active');
    update();
    const sub = AppState.addEventListener('change', update);
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!active) return;
    if (through !== undefined) covered = through;
    inTurn(topUp).catch(() => {}); // tried again next time
  }, [active, through, signedIn]);

  // Not before the app is active: coming back may lock it, and a screen opened just before that would be lost.
  useEffect(() => {
    if (!tapped || !active || signedIn === undefined) return;
    Notifications.clearLastNotificationResponse();
    if (signedIn) router.navigate('/import');
  }, [tapped, active, signedIn]);
}
