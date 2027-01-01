// A browser on a PC has no reminders. The switch moves, so the screen can be checked.
import { useState } from 'react';

export const setReminder = async (_on: boolean) => {};
export function useReminder() {
  const [on, set] = useState(false);
  return { on, denied: false, set };
}
export const useMonthEndReminder = (_signedIn: boolean | undefined, _snapshot: unknown) => {};
