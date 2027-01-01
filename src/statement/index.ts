import { File } from 'expo-file-system';
import { clearPickedFiles, extractPdf } from '../../modules/pdf-text';
import { local } from '../local.ts';
import { parseCsv, parsePdf } from './parse.ts';
import type { MerchantRules, ReadResult } from './types.ts';

// Web is only for checking the app on a PC, where the picker hands out blob: addresses instead of files.
const isBlob = (uri: string) => /^blob:/.test(uri);

/** Removes every temporary copy. Call it when the user gives up on a statement that asked for a password. */
export function discardStatement(uri: string): void {
  try {
    if (isBlob(uri)) URL.revokeObjectURL(uri);
    else {
      clearPickedFiles();
      new File(uri).delete();
    }
  } catch {
    // Already gone; the phone also empties this cache folder by itself.
  }
}

export async function readStatement(file: { uri: string; name: string }, password: string | undefined, rules: MerchantRules): Promise<ReadResult> {
  let keep = false; // the same file is read again once the user has typed the password
  try {
    if (/\.pdf$/i.test(file.name)) {
      const pdf = await extractPdf(file.uri, password);
      if (pdf.status === 'ok') return parsePdf(pdf.words, rules, local.salt());
      if (pdf.status === 'unreadable') return { status: 'unsupported', reason: 'No text could be read from this PDF. Scanned or damaged statements are not supported.' };
      keep = true;
      return pdf;
    }
    if (/\.(?:csv|txt|tsv)$/i.test(file.name)) {
      const bytes = isBlob(file.uri) ? new Uint8Array(await (await fetch(file.uri)).arrayBuffer()) : await new File(file.uri).bytes();
      return parseCsv(new TextDecoder().decode(bytes), rules, local.salt());
    }
    return { status: 'unsupported', reason: 'Choose a PDF or CSV statement. Excel files are not supported.' };
  } catch {
    // The error itself is dropped on purpose: it could quote the statement.
    return { status: 'unsupported', reason: 'This file could not be read.' };
  } finally {
    if (!keep) discardStatement(file.uri);
  }
}
