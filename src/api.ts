import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { ApiError, importProblem, type AuthRoute, type OldKey } from './account.ts';
import type { CategoryChange, ImportRequest, ImportResult, Session, Snapshot } from './contract.ts';
import { SERVER as BUILT_IN } from './environment.ts';

// Web exists only to check the UI on a PC, against `npm run worker:dev`. The app on a phone always uses the Keychain or Keystore.
const web = Platform.OS === 'web';
export const SERVER = web && __DEV__ ? 'http://localhost:8787' : BUILT_IN;
const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

function secret<T>(key: string) {
  return {
    async get(): Promise<T | null> {
      const raw = web ? sessionStorage.getItem(key) : await SecureStore.getItemAsync(key, opts);
      return raw ? JSON.parse(raw) : null;
    },
    async set(value: T | null) {
      if (web) return value ? sessionStorage.setItem(key, JSON.stringify(value)) : sessionStorage.removeItem(key);
      return value ? SecureStore.setItemAsync(key, JSON.stringify(value), opts) : SecureStore.deleteItemAsync(key, opts);
    },
  };
}
/** Holds the recovery code too, until it has been saved. */
export const session = secret<Session>('session');
/** Written by versions before there were accounts, and by a pairing link. */
export const oldKey = secret<OldKey>('connection');

let ended = () => {};
/** Called when the server no longer knows this phone's session. */
export const onSessionEnd = (tell: () => void) => { ended = tell; };

async function send<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  let res: Response;
  try {
    res = await fetch(SERVER + path, {
      method,
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(0);
  }
  if (!res.ok) throw new ApiError(res.status, res.headers.get('Retry-After'));
  return res.status === 204 ? (undefined as T) : res.json();
}

/** As whoever is signed in. An answer that comes after they left is thrown away: it must not reach the next person.
 *  `checks`: the request carries a secret of its own, so a 401 may be about that and not about the session. */
async function call<T>(method: string, path: string, body?: unknown, checks = false): Promise<T> {
  const token = (await session.get())?.token;
  if (!token) throw new ApiError(401);
  const still = async () => (await session.get())?.token === token;
  try {
    const answer = await send<T>(method, path, body, token);
    if (!(await still())) throw new ApiError(401);
    return answer;
  } catch (e) {
    if (!checks && e instanceof ApiError && e.status === 401 && (await still())) {
      await session.set(null);
      ended();
    }
    throw e;
  }
}
/** After a 401 to a request with a secret: returns if that was wrong, and throws if it was the session. */
const stillSignedIn = () => call<unknown>('GET', '/auth/me');
/** With the password once more: false if it was wrong. */
async function withPassword<T>(method: string, path: string, key: string): Promise<T | false> {
  try {
    return await call<T>(method, path, { key }, true);
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 401)) throw e;
    await stillSignedIn();
    return false;
  }
}

export const api = {
  load: () => call<Snapshot>('GET', '/data'),
  import: (r: ImportRequest) => call<ImportResult>('POST', '/imports', r).catch((e) => { throw importProblem(e); }),
  undoImport: (id: string) => call<void>('DELETE', `/imports/${encodeURIComponent(id)}`),
  /** All of them or none, up to 3000 at once; a longer list goes in parts, and sending it again is harmless. */
  async setCategories(changes: CategoryChange[]) {
    for (let i = 0; i < changes.length; i += 3000) await call<void>('PATCH', '/transactions', changes.length === 1 ? changes[0] : { changes: changes.slice(i, i + 3000) });
  },
  eraseAll: () => call<void>('DELETE', '/data'),

  authenticate: (route: AuthRoute, body: { email: string; key: string; recoveryCode?: string }) => send<Session>('POST', `/auth/${route}`, body),
  signOut: (token: string) => send<void>('POST', '/auth/signout', undefined, token),
  /** Moves the history from before accounts into this one. Asking twice is harmless. */
  async claim(accessKey: string): Promise<'moved' | 'taken' | 'wrong'> {
    try {
      await call<void>('POST', '/auth/claim', { accessKey }, true);
      return 'moved';
    } catch (e) {
      const status = e instanceof ApiError ? e.status : null;
      if (status === 409) return 'taken';
      if (status === 401) await stillSignedIn();
      else if (status !== 400) throw e; // 400: not a key at all
      return 'wrong';
    }
  },
  /** False if the password was wrong. */
  deleteAccount: async (key: string) => (await withPassword<void>('DELETE', '/account', key)) !== false,
  /** The one before stops working. False if the password was wrong. */
  newRecoveryCode: (key: string) => withPassword<{ recoveryCode: string }>('POST', '/auth/recovery', key),
};
