import { requireNativeModule } from 'expo';

type Native = { stretch(password: string, salt: string, rounds: number): Promise<string> };

/** PBKDF2-HMAC-SHA256 of the UTF-8 bytes, 32 bytes long, as base64url without padding. Off the main thread; takes about a second. */
export const stretch = (password: string, salt: string, rounds: number): Promise<string> =>
  requireNativeModule<Native>('StretchKey').stretch(password, salt, rounds);
