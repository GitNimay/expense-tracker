import { addMonths, daysInMonth } from './analytics.ts';
import { localDate } from './ui/format.ts';

/** When the month-end reminder comes, on the phone's own clock. */
export const REMINDER_HOUR = 19;

/** The last days of this month and the ones after it, as 'YYYY-MM-DD'. This month's is left out once its hour has come. */
export function monthEnds(now: Date, count: number): string[] {
  const today = localDate(now.getTime());
  const ends = Array.from({ length: count + 1 }, (_, i) => {
    const month = addMonths(today.slice(0, 7), i);
    return `${month}-${daysInMonth(month)}`;
  });
  return ends.slice(ends[0] === today && now.getHours() >= REMINDER_HOUR ? 1 : 0).slice(0, count);
}
