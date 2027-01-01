// pdf.js text -> words with positions. Used by the web build and the Node tests.
import type { getDocument } from 'pdfjs-dist';
import type { PdfResult, PdfWord } from '../../src/statement/types.ts';

/** ponytail: word positions inside one text run are spread evenly per character; off by a few points in long runs. */
export function splitWords(text: string, page: number, x: number, y: number, w: number, h: number): PdfWord[] {
  const per = w / text.length;
  return [...text.matchAll(/\S+/g)].map((m) => ({
    text: m[0], page, x: x + m.index * per, y, w: m[0].length * per, h,
  }));
}

export async function extractWith(open: typeof getDocument, data: Uint8Array, password?: string): Promise<PdfResult> {
  const task = open({ data, password: password || undefined, verbosity: 0 });
  try {
    const pdf = await task.promise;
    const words: PdfWord[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n);
      // The viewport applies crop box and rotation, and has a top-left origin.
      const view = page.getViewport({ scale: 1 });
      for (const item of (await page.getTextContent()).items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5]);
        words.push(...splitWords(item.str, n - 1, x, y - item.height, item.width, item.height));
      }
    }
    return words.length ? { status: 'ok', words } : { status: 'unreadable' };
  } catch (e) {
    const { name, code } = e as { name?: string; code?: number };
    if (name !== 'PasswordException') return { status: 'unreadable' };
    return { status: code === 2 && password ? 'wrong_password' : 'needs_password' };
  } finally {
    await task.destroy();
  }
}
