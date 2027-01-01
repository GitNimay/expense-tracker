// Who is signed in, and whose data this phone holds (docs/accounts.md). No React here, so that tests/session.test.ts can close
// the app at every step. Rule: what exists only on this phone is deleted when somebody asks for it, never because something failed.
import { stretch } from '../modules/stretch-key';
import { mayStay, sameServer, stretchInput, type AuthRoute, type OldKey } from './account.ts';
import { api, oldKey, SERVER, session } from './api.ts';
import type { Session } from './contract.ts';
import { local } from './local.ts';

export type Who = { session: Session | null; old: OldKey | null };

/** Throws if the Keychain cannot be read, which must not pass for being signed out. */
export async function who(): Promise<Who> {
  const now = { session: await session.get(), old: await oldKey.get() };
  if (now.session) settle(now.session.email, now.old); // in case the app was closed while signing in
  return now;
}
function settle(email: string, old: OldKey | null) {
  if (!mayStay(local.owner(), email, old)) local.clear();
  if (!old) local.setOwner(email);
}
/** Whether signing in as `email` deletes something that exists only here. Ask first. */
export const wouldLose = async (email: string) => !mayStay(local.owner(), email, await oldKey.get()) && local.precious();

/** `email` from cleanEmail(), `recoveryCode` from cleanCode(). */
export async function authenticate(route: AuthRoute, email: string, password: string, recoveryCode?: string) {
  const old = await oldKey.get(); // first: if it cannot be read, nothing has happened yet
  const key = await stretch(...stretchInput(email, password));
  const mine = await api.authenticate(route, { email, key, ...(recoveryCode && { recoveryCode }) });
  await session.set(mine);
  settle(mine.email, old);
}
/** The recovery code has been written down. This was the only copy. */
export async function codeSaved() {
  const mine = await session.get();
  if (mine) await session.set({ token: mine.token, email: mine.email });
}

/** Kept like the first one: shown until it is saved, also when the app is closed. False if the password was wrong. */
export async function newRecoveryCode(password: string) {
  const answer = await api.newRecoveryCode(await stretch(...stretchInput(await signedIn(), password)));
  const mine = answer && (await session.get());
  if (!mine) return false;
  await session.set({ ...mine, recoveryCode: answer.recoveryCode });
  return true;
}

const signedIn = async () => {
  const mine = await session.get();
  if (!mine) throw new Error('Nobody is signed in');
  return mine.email;
};
/** From here on the data on this phone is this person's, and the old key is not needed any more. */
async function finish(email: string) {
  local.setOwner(email);
  await oldKey.set(null);
}
/** Gives the history from before accounts to whoever is signed in. Only when it has moved is the old key dropped; until then it can
 *  be called again, whatever happened in between. */
export async function moveHistory() {
  const email = await signedIn();
  const old = await oldKey.get();
  if (old) {
    const answer = await claim(old);
    if (answer === 'taken' || (answer === 'wrong' && !(await movedBefore()))) return answer;
  }
  await finish(email);
  return 'moved';
}
/** It did move, the answer got lost, and the key has been retired since: then this account holds the bank accounts this phone knows. */
async function movedBefore() {
  const known = new Set(local.snapshot()?.snapshot.accounts.map((a) => a.id));
  return known.size > 0 && (await api.load()).accounts.some((a) => known.has(a.id));
}
/** Goes on without the old history, because the person said so. It stays on the server. */
export async function leaveHistory() {
  const email = await signedIn();
  if (local.owner() !== email) local.clear();
  await finish(email);
}
/** From a pairing link, for somebody already signed in. What this phone holds is theirs already. */
export const claim = async (old: OldKey) => (sameServer(old.url, SERVER) ? api.claim(old.token) : 'wrong');

async function leave() {
  const mine = await session.get();
  await session.set(null);
  if (mine) void api.signOut(mine.token).catch(() => {}); // without a connection it runs out by itself
}
/** To sign in as somebody else in the middle of moving the history: everything stays for them. */
export const changeAccount = leave;
export async function signOut() {
  await leave();
  local.clear();
}
/** False if the password was wrong. */
export async function deleteAccount(password: string) {
  const email = await signedIn();
  if (!(await api.deleteAccount(await stretch(...stretchInput(email, password))))) return false;
  await session.set(null);
  local.clear();
  return true;
}
/** All history, here and on the server. The account stays. */
export async function eraseAll() {
  const email = await signedIn();
  await api.eraseAll();
  local.clear();
  local.setOwner(email);
}
