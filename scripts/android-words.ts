// Feeds what Android read from tests/fixtures/*.pdf (modules/pdf-text, FixturesTest.kt) to the app's own parser and compares the
// rows with *.expected.json:  node scripts/android-words.ts <folder with the .json files>   .github/workflows/android-pdf.yml runs it.
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parsePdf } from '../src/statement/parse.ts';
import type { PdfResult } from '../src/statement/types.ts';

const folder = process.argv[2];
if (!folder) throw new Error('Usage: node scripts/android-words.ts <folder>');
type Read = Record<'none' | 'wrong' | 'right', PdfResult>;
const read = (name: string): Read => JSON.parse(readFileSync(`${folder}/${name}.json`, 'utf8'));
const expected = (name: string) => JSON.parse(readFileSync(new URL(`../tests/fixtures/${name}.expected.json`, import.meta.url), 'utf8'));
const statement = (name: string, pdf: PdfResult) => {
  assert.equal(pdf.status, 'ok', name);
  const result = pdf.status === 'ok' ? parsePdf(pdf.words, {}) : null;
  assert.equal(result?.status, 'ok', `${name}: ${JSON.stringify(result).slice(0, 200)}`);
  return result?.status === 'ok' ? result.statement : assert.fail();
};

for (const [name, rows] of [['hdfc', 'hdfc'], ['hdfc-long', 'hdfc-long'], ['hdfc-card', 'hdfc-card'], ['hdfc-card-new', 'hdfc-card'], ['icici', 'icici'], ['hdfc-combined', 'hdfc'], ['hdfc-locked', 'hdfc']]) {
  const all = read(`${name}.pdf`);
  const s = statement(name, name === 'hdfc-locked' ? all.right : all.none);
  assert.deepEqual(s.txns.map((t) => [t.date, t.amountPaise, t.direction]), expected(rows).rows, name);
  assert.equal(s.reconciled, true, name);
  console.log(`${name}: ${s.txns.length} rows as expected, and they add up`);
}
assert.equal(statement('hdfc-tampered', read('hdfc-tampered.pdf').none).reconciled, false);
const locked = read('hdfc-locked.pdf');
assert.deepEqual([locked.none, locked.wrong], [{ status: 'needs_password' }, { status: 'wrong_password' }]);
assert.deepEqual(read('damaged').none, { status: 'unreadable' });
console.log('hdfc-tampered: noticed. hdfc-locked: asks for a password, refuses a wrong one. Not a PDF: unreadable');
