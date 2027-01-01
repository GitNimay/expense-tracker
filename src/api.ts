import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import type { CategoryChange, ImportRequest, ImportResult, Snapshot } from './contract.ts';

export type Connection = { url: string; token: string };
const KEY = 'connection';
// Web exists only to check the UI on a PC; the iPhone app always uses the Keychain.
const web = Platform.OS === 'web';
const opts = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

export async function getConnection(): Promise<Connection | null> {
  const raw = web ? sessionStorage.getItem(KEY) : await SecureStore.getItemAsync(KEY, opts);
  return raw ? JSON.parse(raw) : null;
}
export async function saveConnection(c: Connection | null) {
  if (c) checkUrl(c.url);
  if (web) return c ? sessionStorage.setItem(KEY, JSON.stringify(c)) : sessionStorage.removeItem(KEY);
  return c ? SecureStore.setItemAsync(KEY, JSON.stringify(c), opts) : SecureStore.deleteItemAsync(KEY, opts);
}

/** Only https://host[:port]. An "@" could otherwise make a hostile address look like yours. */
function checkUrl(url: string) {
  if (/^https:\/\/[a-z0-9.-]+(:\d+)?\/?$/i.test(url)) return;
  if (web && __DEV__ && /^http:\/\/localhost:\d+\/?$/.test(url)) return;
  throw new Error('The server address must look like https://name.workers.dev');
}

async function call<T>(method: string, path: string, body?: unknown, connection?: Connection): Promise<T> {
  const c = connection ?? (await getConnection());
  if (!c) throw new Error('This phone is not connected yet.');
  checkUrl(c.url);
  let res: Response;
  try {
    res = await fetch(c.url.replace(/\/$/, '') + path, {
      method,
      headers: { Authorization: `Bearer ${c.token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error("Can't reach your server. Check your internet connection and try again.");
  }
  if (res.status === 401) throw new Error('Your access key was not accepted. Connect this phone again in Settings.');
  if (!res.ok) throw new Error(`The server could not complete this (error ${res.status}). Nothing was lost; try again.`);
  return res.status === 204 ? (undefined as T) : res.json();
}

export const api = {
  /** Pass a connection to test it before saving. */
  load: (c?: Connection) => call<Snapshot>('GET', '/data', undefined, c),
  import: (r: ImportRequest) => call<ImportResult>('POST', '/imports', r),
  undoImport: (id: string) => call<void>('DELETE', `/imports/${encodeURIComponent(id)}`),
  /** All of them or none, up to 3000 at once; a longer list goes in parts, and sending it again is harmless. */
  async setCategories(changes: CategoryChange[]) {
    for (let i = 0; i < changes.length; i += 3000) await call<void>('PATCH', '/transactions', changes.length === 1 ? changes[0] : { changes: changes.slice(i, i + 3000) });
  },
  eraseAll: () => call<void>('DELETE', '/data'),
};
