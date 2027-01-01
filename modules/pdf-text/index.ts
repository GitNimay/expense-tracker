import { requireNativeModule } from 'expo';
import type { PdfResult } from '../../src/statement/types.ts';

type Native = {
  extractPdf(uri: string, password: string | null): Promise<PdfResult>;
  protectStorage(): void;
  clearPickedFiles(): void;
};

/** Looked up on first use, so the rest of the app still opens in a build without this module. */
export const extractPdf = (uri: string, password?: string): Promise<PdfResult> =>
  requireNativeModule<Native>('PdfText').extractPdf(uri, password ?? null);

/** Keeps phone-only data out of backups and encrypted while the phone is locked. Call before the database opens. */
export const protectStorage = () => requireNativeModule<Native>('PdfText').protectStorage();

/** Deletes every copy the phone and the picker made of chosen statements, and on Android what was last exported. */
export const clearPickedFiles = () => requireNativeModule<Native>('PdfText').clearPickedFiles();
