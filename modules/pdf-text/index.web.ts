// Only for checking the app in a browser on a PC; the phones use PDFKit and PDFBox (ios/, android/).
import type { PdfResult } from '../../src/statement/types.ts';
import { extractWith } from './words.ts';

export async function extractPdf(uri: string, password?: string): Promise<PdfResult> {
  const data = new Uint8Array(await (await fetch(uri)).arrayBuffer());
  // Importing the worker registers it on globalThis; pdf.js then runs it on this thread, with no worker file to serve.
  await import('pdfjs-dist/build/pdf.worker.mjs' as string);
  return extractWith((await import('pdfjs-dist')).getDocument, data, password);
}

export const protectStorage = () => {};
export const clearPickedFiles = () => {};
