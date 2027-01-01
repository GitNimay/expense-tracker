// The rules of signing in (docs/accounts.md): what is typed, what is said when it fails, whose data is on the phone. Pure.
import type { Session } from './contract.ts';

/** How a phone was connected before there were accounts. The token still opens that history, until it is claimed. */
export type OldKey = { url: string; token: string };
export type AuthRoute = 'signin' | 'signup' | 'reset';

const ROUNDS = 600_000;
const SHORTEST = 10, LONGEST = 128;

/** As it is stored and sent, or null if it cannot be an address. */
export function cleanEmail(typed: string): string | null {
  const email = typed.trim();
  // Checked before it is lowered: a few letters outside ASCII turn into plain ones.
  return email.length <= 254 && /^[\x21-\x7e]+$/.test(email) && /^[^@]+@[^@]+\.[^@.]{2,}$/.test(email) ? email.toLowerCase() : null;
}
/** What to stretch, in the order stretch() takes it. `email` is from cleanEmail(). */
export const stretchInput = (email: string, password: string) => [password.normalize('NFKC'), `expense-tracker|v1|${email}`, ROUNDS] as const;
/** Only for a new password: the server never sees it and cannot check. */
export function passwordProblem(password: string): string | null {
  const length = [...password].length;
  return length < SHORTEST ? `At least ${SHORTEST} characters` : length > LONGEST ? `At most ${LONGEST} characters` : null;
}
/** A recovery code as it is sent, from however it was typed, or null if it is not one. */
export function cleanCode(typed: string): string | null {
  const code = typed.toUpperCase().replace(/[\s\p{Pd}]/gu, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  return /^[0-9A-HJKMNP-TV-Z]{20}$/.test(code) ? code : null;
}
/** XXXXX-XXXXX-XXXXX-XXXXX */
export const showCode = (code: string) => (code.match(/.{1,5}/g) ?? []).join('-');

/** An answer that was not a success; status 0 is no answer at all. The message is fit to show. */
export class ApiError extends Error {
  status: number;
  retryAfter: string | null;
  constructor(status: number, retryAfter: string | null = null) {
    super(
      status === 0 ? "Can't connect. Check your internet connection and try again."
        : status === 401 ? 'Sign in again to go on.'
          : status === 429 ? `Too many attempts. Try again in ${wait(retryAfter)}.`
            : `That did not work (error ${status}). Nothing was lost; try again.`);
    this.status = status;
    this.retryAfter = retryAfter;
  }
}
function wait(retryAfter: string | null) {
  const seconds = Number(retryAfter); // a date, which is allowed too, is not a number
  if (!(seconds > 0)) return 'a few minutes';
  if (seconds < 60) return 'a minute';
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? 'a minute' : minutes <= 90 ? `${minutes} minutes` : `${Math.ceil(minutes / 60)} hours`;
}
/** An import has limits of its own: so many in a day, and so much in an account. */
export function importProblem(e: unknown): unknown {
  if (!(e instanceof ApiError)) return e;
  if (e.status === 429) e.message = `Daily limit reached. Try again ${e.retryAfter ? `in ${wait(e.retryAfter)}` : 'tomorrow'}.`;
  if (e.status === 403) e.message = 'Your account is full. Undo an older import to make room.';
  return e;
}
/** What to say when signing in, signing up or a reset failed. */
export function authProblem(route: AuthRoute, e: unknown): string {
  if (!(e instanceof ApiError)) return 'Something went wrong. Try again.';
  if (e.status === 401) return route === 'reset' ? 'Wrong email or recovery code' : 'Wrong email or password';
  if (e.status === 409) return 'This email already has an account';
  if (e.status === 403) return 'There is no room for new accounts';
  if (e.status === 400) return 'Check the email address';
  return e.message;
}

/** The old key goes to the server it came from and to no other. */
export const sameServer = (url: string, server: string) => url.trim().replace(/\/$/, '').toLowerCase() === server;

/** The one thing to show: signing in, the recovery code until it is saved, the history from before accounts until it is moved,
 *  or the app. Worked out from what is stored, so closing the app half-way changes nothing. */
export const stageOf = (session: Session | null, old: OldKey | null) => (!session ? 'out' : session.recoveryCode ? 'code' : old ? 'move' : 'in');
export type Stage = ReturnType<typeof stageOf>;

/** Whether the data kept only on this phone may stay when `email` signs in. Without an owner it is from before accounts,
 *  and belongs to whoever holds the old key: it waits, unseen, until that key has been claimed. */
export const mayStay = (owner: string | null, email: string, old: OldKey | null) => (owner === null ? old !== null : owner === email);
