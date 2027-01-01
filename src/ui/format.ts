// Dates stay 'YYYY-MM-DD' / 'YYYY-MM' strings; these only make them readable.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

const name = (date: string) => MONTHS[Number(date.slice(5, 7)) - 1];
/** December 2026 */
export const monthYear = (date: string) => `${name(date)} ${date.slice(0, 4)}`;
/** December */
export const monthName = name;
/** Dec */
export const monthShort = (date: string) => name(date).slice(0, 3);
/** 5 Dec 2026 */
export const dayLong = (date: string) => `${Number(date.slice(8, 10))} ${monthShort(date)} ${date.slice(0, 4)}`;
/** 5 Dec */
export const day = (date: string) => `${Number(date.slice(8, 10))} ${monthShort(date)}`;
/** 1 to 30 Nov, or 12 Oct to 11 Nov */
export const range = (from: string, to: string) => `${from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8)) : day(from)} to ${day(to)}`;
/** name.workers.dev */
export const host = (url: string) => url.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** The phone's local date, or that of an ISO timestamp, as YYYY-MM-DD. */
export const localDate = (at: string | number = Date.now()) => {
  const d = new Date(at);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
