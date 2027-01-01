import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { extractWith } from '../modules/pdf-text/words.ts';
import { ImportRequest } from '../src/schema.ts';
import { parseCsv, parsePdf } from '../src/statement/parse.ts';
import { hasSensitive } from '../src/statement/redact.ts';
import type { ParsedStatement, PdfWord, ReadResult } from '../src/statement/types.ts';

const fixture = (name: string) => new URL(`./fixtures/${name}`, import.meta.url);
const extract = (name: string, password?: string) => extractWith(getDocument, new Uint8Array(readFileSync(fixture(name))), password);
const wordsOf = async (name: string, password?: string): Promise<PdfWord[]> => {
  const result = await extract(name, password);
  assert.equal(result.status, 'ok');
  return result.status === 'ok' ? result.words : [];
};
const ok = (r: ReadResult): ParsedStatement => {
  assert.equal(r.status, 'ok', JSON.stringify(r));
  return (r as Extract<ReadResult, { status: 'ok' }>).statement;
};
const pdf = async (name: string, password?: string) => ok(parsePdf(await wordsOf(name, password), {}));
const csvText = (name: string) => readFileSync(fixture(name), 'utf8');
const rows = (s: ParsedStatement) => s.txns.map((t) => [t.date, t.amountPaise, t.direction]);
const expected = (name: string) => JSON.parse(csvText(`${name}.expected.json`)).rows;

const words = await wordsOf('hdfc.pdf');

test('HDFC: every row on every page, reconciled, with period, bank and last four digits', async () => {
  const s = ok(parsePdf(words, {}));
  assert.ok(new Set(words.map((w) => w.page)).size > 1);
  assert.deepEqual(rows(s), expected('hdfc'));
  const { txns, check, ...rest } = s;
  assert.deepEqual(check, { openingPaise: 1234567, closingPaise: 5902519, differencePaise: 0, issues: [] });
  assert.deepEqual(rest, { bank: 'HDFC', last4: '1234', periodStart: '2024-04-01', periodEnd: '2024-04-30', reconciled: true });
  // What gets uploaded satisfies the contract.
  ImportRequest.parse({
    account: { id: crypto.randomUUID(), bank: s.bank }, periodStart: s.periodStart, periodEnd: s.periodEnd,
    reconciled: s.reconciled, txns: txns.map(({ merchant, ...t }) => t),
  });
});

test('wrapped narrations are read whole, and headers and footers do not leak into them', () => {
  const s = ok(parsePdf(words, {}));
  assert.deepEqual(s.txns.slice(0, 12).map((t) => [t.merchant, t.category]), [
    ['Swiggy', 'Food'], ['Transfer to person', 'Food'], ['Acme Widgets', 'Income'], ['Amazon', 'Shopping'], ['ATM withdrawal', 'Cash'],
    ['Shree Test Medical Stores', 'Healthcare'], ['Shree Test Medical Stores', 'Healthcare'], ['Shree Test Medical Stores', 'Healthcare'],
    ['Credit card payment', 'Card bills'], ['Indian Clearing Corp', 'Investments'], ['Transfer from person', 'Transfers'], ['Amazon', 'Shopping'],
  ]);
  assert.deepEqual([...new Set(s.txns.slice(12, -1).map((t) => t.merchant))].sort(),
    ['Airtel', 'BPCL', 'Test Darshini Foods', 'Transfer to person', 'Uber', 'Zomato']);
  for (const t of s.txns) assert.ok(!hasSensitive(t.merchant), t.merchant);
});

test('seq numbers identical rows in order', () => {
  const s = ok(parsePdf(words, {}));
  assert.deepEqual(s.txns.filter((t) => t.amountPaise === 10000).map((t) => [t.date, t.seq]), [['2024-04-04', 0], ['2024-04-04', 1], ['2024-04-05', 0]]);
  const keys = s.txns.map((t) => `${t.date}|${t.amountPaise}|${t.direction}|${t.seq}`);
  assert.equal(new Set(keys).size, keys.length);
});

test('password: needed, wrong, right', async () => {
  assert.deepEqual(await extract('hdfc-locked.pdf'), { status: 'needs_password' });
  assert.deepEqual(await extract('hdfc-locked.pdf', ''), { status: 'needs_password' });
  assert.deepEqual(await extract('hdfc-locked.pdf', 'nope'), { status: 'wrong_password' });
  assert.deepEqual(rows(await pdf('hdfc-locked.pdf', 'TEST1234')), expected('hdfc'));
  assert.deepEqual(rows(await pdf('hdfc-turned.pdf', 'TEST1234')), expected('hdfc')); // also turned, cropped and locked with AES-256
  assert.deepEqual(await extractWith(getDocument, new TextEncoder().encode('not a pdf')), { status: 'unreadable' });
});

test('anything that does not add up is not reconciled', async () => {
  assert.equal((await pdf('hdfc-tampered.pdf')).reconciled, false);
  const change = (match: (w: PdfWord) => boolean, text: string | null) => {
    const at = words.findIndex(match);
    assert.ok(at >= 0);
    return ok(parsePdf(words.flatMap((w, i) => (i !== at ? [w] : text === null ? [] : [{ ...w, text }])), {}));
  };
  const first = words.find((w) => w.text === '456.50')!;
  const cases: Record<string, [(w: PdfWord) => boolean, string | null]> = {
    'amount unreadable': [(w) => w === first, '4S6.50'],
    'amount missing': [(w) => w === first, null],
    'amount without paise': [(w) => w === first, '456'],
    'date missing': [(w) => w.y === first.y && w.page === first.page && w.text === '01/04/24', null],
    'impossible date': [(w) => w.y === first.y && w.page === first.page && w.text === '01/04/24', '31/02/24'],
    'balance changed': [(w) => w.text === '11,889.17', '11,889.18'],
    'opening balance changed': [(w) => w.text === '12,345.67', '12,345.68'],
    'summary count changed': [(w) => w.text === '63', '62'],
  };
  for (const [name, [match, text]] of Object.entries(cases)) assert.equal(change(match, text).reconciled, false, name);
  // Whole rows lost, in the middle and at the very end.
  const row = words.filter((w) => w.page === first.page && w.y === first.y);
  const lastInterest = words.filter((w) => w.text === 'INTEREST').at(-1)!;
  const lastRow = words.filter((w) => w.page === lastInterest.page && w.y === lastInterest.y);
  for (const gone of [row, lastRow]) assert.equal(ok(parsePdf(words.filter((w) => !gone.includes(w)), {})).reconciled, false);
  // An amount printed in the other column contradicts the balance.
  const moved = words.map((w) => (w === first ? { ...w, x: w.x + 68 } : w));
  assert.equal(ok(parsePdf(moved, {})).reconciled, false);
});

test('layouts of genuine HDFC statements: headings only on page 1, an OD limit above every page, a last page with only a summary', async () => {
  const long = await pdf('hdfc-long.pdf');
  assert.deepEqual(rows(long), expected('hdfc-long'));
  assert.ok(long.txns.length > 200);
  assert.deepEqual([long.reconciled, long.check.issues, long.last4, long.periodStart, long.periodEnd], [true, [], '1234', '2026-04-01', '2026-07-01']);
  for (const t of long.txns) assert.doesNotMatch(t.merchant, /sample street|nagar|maharashtra/i);
  const combined = await pdf('hdfc-combined.pdf');
  assert.deepEqual(rows(combined), expected('hdfc'));
  assert.deepEqual([combined.bank, combined.last4, combined.check], ['HDFC', '1234', { openingPaise: 1234567, closingPaise: 5902519, differencePaise: 0, issues: [] }]);
});

const isMoney = (w: PdfWord) => /^[\d,]+\.\d\d$/.test(w.text);
const sameLine = (a: PdfWord | undefined, b: PdfWord) => a !== undefined && a.page === b.page && Math.abs(a.y - b.y) < 2;
/** Joins neighbours on a line that are less than `gap` apart, as PDFKit may. */
const glue = (all: PdfWord[], gap: number, when = (_a: PdfWord, _b: PdfWord) => true) => all.reduce<PdfWord[]>((out, w) => {
  const last = out.at(-1);
  if (sameLine(last, w) && w.x > last!.x && w.x - last!.x - last!.w < gap && when(last!, w)) out[out.length - 1] = { ...last!, text: last!.text + w.text, w: w.x + w.w - last!.x };
  else out.push(w);
  return out;
}, []);
const summaryAt = (all: PdfWord[]) => all.find((w) => w.text === 'SUMMARY')!;
const withoutSummary = (all: PdfWord[]) => all.filter((w) => w.page !== summaryAt(all).page || w.y < summaryAt(all).y - 1);

test('words as PDFKit may cut them: the same rows, and still reconciled', async () => {
  for (const name of ['hdfc.pdf', 'hdfc-long.pdf', 'hdfc-combined.pdf']) {
    const all = (await wordsOf(name)).sort((a, b) => a.page - b.page || a.y - b.y || a.x - b.x);
    const summary = summaryAt(all);
    const inSummary = (w: PdfWord) => w.page === summary.page && w.y >= summary.y - 1;
    const cut = (after: number, c: string) => all.flatMap((w) => {
      const at = w.text.indexOf(c) + after;
      if (!isMoney(w) || !w.text.includes(c)) return [w];
      const left = (w.w * at) / w.text.length;
      return [{ ...w, text: w.text.slice(0, at), w: left }, { ...w, text: w.text.slice(at), x: w.x + left, w: w.w - left }];
    });
    const withdrawals = all.find((w) => /^Withdrawals?$/.test(w.text))!;
    const shapes: Record<string, PdfWord[]> = {
      'line-height boxes': all.map((w, i) => ({ ...w, y: w.y - w.h * (i % 4) * 0.06, h: w.h * (1 + (i % 4) * 0.1) })),
      'cells at different heights': all.map((w, i) => ({ ...w, y: w.y + (i % 4) - 1.5 })),
      'any order': [...all].sort((a, b) => a.text.localeCompare(b.text)),
      'bold printed twice': all.flatMap((w) => [w, { ...w, x: w.x + 0.3 }]),
      'date glued to narration': glue(all, 8, (a, b) => /^\d\d\/\d\d\/\d+$/.test(a.text) && /^[A-Z]/.test(b.text)),
      'amount glued to balance': glue(all, 200, (a, b) => isMoney(a) && isMoney(b)),
      'spaces lost in the summary': glue(all, 4, (_, b) => inSummary(b)),
      'counts glued': glue(all, 150, (a, b) => inSummary(a) && /^\d+$/.test(a.text + b.text)),
      'split after a comma': cut(1, ','),
      'split at the point': cut(0, '.'),
      'summary values on several lines': all.map((w) => (inSummary(w) && /^[\d,.]+$/.test(w.text) ? { ...w, y: w.y + (w.x % 3) * 4 } : w)),
      'summary labels on several lines': all.map((w) => (inSummary(w) && /^(?:Opening|Closing|Debits|Credits|Bal|Balance)$/.test(w.text) ? { ...w, y: w.y - (w.x % 3) * 3 } : w)),
      'no summary heading': all.filter((w) => !(inSummary(w) && /^(?:STATEMENT|SUMMARY|:-)$/.test(w.text))),
      'no summary': withoutSummary(all),
      'small withdrawals nearer to the next heading': all.map((w) => (isMoney(w) && !inSummary(w) && w.x + w.w > withdrawals.x + 20 && w.x + w.w < withdrawals.x + 75 ? { ...w, x: w.x + 18 } : w)),
    };
    for (const [shape, changed] of Object.entries(shapes)) {
      const s = ok(parsePdf(changed, {}));
      assert.deepEqual(rows(s), expected(name === 'hdfc-long.pdf' ? 'hdfc-long' : 'hdfc'), `${name}: ${shape}`);
      assert.deepEqual([s.reconciled, s.check.issues], [true, []], `${name}: ${shape}`);
    }
  }
});

test('any single row lost, doubled, changed or turned round is noticed, and the reason says where', () => {
  const plain = withoutSummary(words);
  const dates = words.filter((w) => /^\d\d\/04\/24$/.test(w.text) && w.x < 60);
  assert.equal(dates.length, 67);
  const check = (all: PdfWord[]) => {
    const s = ok(parsePdf(all, {}));
    assert.equal(s.reconciled, !s.check.issues.length);
    return s.check;
  };
  dates.forEach((date, i) => {
    const row = words.filter((w) => sameLine(date, w));
    const [amount, balance] = row.filter(isMoney);
    const swap = (from: PdfWord, to: Partial<PdfWord>) => (w: PdfWord) => (w === from ? { ...w, ...to } : w);
    const changes: Record<string, (w: PdfWord) => PdfWord | PdfWord[]> = {
      lost: (w) => (row.includes(w) ? [] : w),
      'date lost': (w) => (w === date ? [] : w),
      'amount lost': (w) => (w === amount ? [] : w),
      'one paisa more': swap(amount, { text: amount.text.replace(/\d$/, (d) => String((Number(d) + 1) % 10)) }),
      'digit more': swap(amount, { text: `1${amount.text}` }),
      'other column': swap(amount, { x: amount.x + (amount.x + amount.w > 500 ? -68 : 68) }),
      'balance changed': swap(balance, { text: `1${balance.text}` }),
      doubled: (w) => (row.includes(w) ? [w, { ...w, y: w.y + 5 }] : w),
    };
    for (const [name, change] of Object.entries(changes)) {
      assert.ok(check(words.flatMap(change)).issues.length, `${name}, row ${i}`);
      // Without a summary the ends are not proven: nothing printed contradicts a first or last row.
      if (i > 0 && i < 66) assert.ok(check(plain.flatMap(change)).issues.length, `${name}, row ${i}, no summary`);
    }
  });

  const row = words.filter((w) => sameLine(dates[9], w));
  const next = '2024-04-08';
  assert.deepEqual(check(plain.filter((w) => !row.includes(w))).issues, [{ kind: 'gap', amountPaise: 500000, date: next }]);
  assert.deepEqual(check(plain.filter((w) => w !== dates[9])).issues, [{ kind: 'unread', amountPaise: 500000, date: next }]);
  assert.deepEqual(check(words.map((w) => (w.text === '63' ? { ...w, text: '62' } : w))).issues, [{ kind: 'totals', amountPaise: null, date: null }]);
  assert.deepEqual(check(words.filter((w) => !row.includes(w))).differencePaise, -500000);
  const noBalances = check(plain.filter((w) => !(isMoney(w) && w.x + w.w > 600)));
  assert.deepEqual(noBalances, { openingPaise: null, closingPaise: null, differencePaise: null, issues: [{ kind: 'no-balance', amountPaise: null, date: null }] });
  const many = check(plain.filter((w, i) => !(isMoney(w) && w.x + w.w < 540 && i % 2)));
  assert.ok(many.issues.length <= 20);
});

test('two lost rows that cancel out leave the balances intact, but not the printed totals', async () => {
  const all = await wordsOf('hdfc-long.pdf');
  const pair = all.filter((w) => w.text === '500.00' && w.x > 400).slice(0, 2);
  const lost = all.filter((w) => !pair.some((p) => sameLine(p, w)));
  const s = ok(parsePdf(lost, {}));
  assert.equal(s.txns.length, 238);
  assert.deepEqual(s.check.issues.map((i) => i.kind), ['totals', 'totals']);
});

test('ICICI PDF: newest first, two-line headings, narration centred on its date', async () => {
  const s = await pdf('icici.pdf');
  assert.deepEqual(rows(s), expected('icici'));
  assert.deepEqual([s.bank, s.last4, s.periodStart, s.periodEnd, s.reconciled], ['ICICI', '5678', '2024-05-01', '2024-05-31', true]);
  assert.deepEqual(s.txns.map((t) => [t.merchant, t.category]), [
    ['Transfer to person', 'People'], ['Zepto', 'Groceries'], ['Transfer from person', 'Transfers'], ['Tata Power', 'Bills'],
    ['ATM withdrawal', 'Cash'], ['Apollo', 'Healthcare'], ['Acme Widge Ts', 'Income'], // the bank broke the line inside the word
  ]);
});

test('HDFC credit card, old and new look; refused when its totals do not match', async () => {
  for (const name of ['hdfc-card.pdf', 'hdfc-card-new.pdf']) {
    const s = await pdf(name);
    assert.deepEqual(rows(s), expected('hdfc-card'));
    assert.deepEqual([s.bank, s.last4, s.reconciled], ['HDFC', '4321', true]);
    assert.deepEqual(s.check, { openingPaise: -1500050, closingPaise: -1261400, differencePaise: 0, issues: [] });
    assert.deepEqual(s.txns.map((t) => [t.merchant, t.category]).slice(0, 4),
      [['Swiggy', 'Food'], ['Air India', 'Travel'], ['Credit card payment', 'Card bills'], ['Amazon', 'Shopping']]);
    const short = (await wordsOf(name)).filter((w) => w.text !== '645.00');
    assert.equal(parsePdf(short, {}).status, 'unsupported');
  }
});

test('CSV: HDFC padding and unquoted commas; ICICI quotes, BOM, CRLF, preamble and line breaks in cells', () => {
  const hdfc = ok(parseCsv(csvText('hdfc.csv'), {}));
  assert.deepEqual(rows(hdfc), expected('hdfc'));
  assert.deepEqual([hdfc.bank, hdfc.reconciled], ['HDFC', true]);
  const raw = csvText('icici.csv');
  assert.ok(raw.startsWith('\uFEFF') && raw.includes('\r\n'));
  const icici = ok(parseCsv(raw, {}));
  assert.deepEqual(rows(icici), expected('icici'));
  assert.deepEqual([icici.bank, icici.last4, icici.reconciled], ['ICICI', '5678', true]);
  // The same statement as PDF and CSV gives the same rows, so importing both adds nothing twice.
  assert.deepEqual(hdfc.txns, ok(parsePdf(words, {})).txns);

  const lines = csvText('hdfc.csv').split('\n');
  assert.equal(ok(parseCsv(lines.filter((_, i) => i !== 20).join('\n'), {})).reconciled, false, 'row removed');
  assert.equal(ok(parseCsv(lines.map((l, i) => (i === 20 ? l.replace(/\d\d\/04\/24/, 'soon') : l)).join('\n'), {})).reconciled, false, 'bad date');
  assert.equal(ok(parseCsv(lines.map((l, i) => (i === 20 ? l.replace(/,\s*(\d+\.\d\d) ,/, ',12x ,') : l)).join('\n'), {})).reconciled, false, 'bad amount');
  // A cell that can't be read: the next balance proves it, except in the last row.
  const unread = (at: number) => ok(parseCsv(lines.map((l, i) => (i === at ? l.replace(/[\d.]+ $/, '#9 ') : l)).join('\n'), {})).check.issues;
  assert.deepEqual(unread(20), []);
  assert.deepEqual(unread(lines.length - 2), [{ kind: 'no-balance', amountPaise: null, date: null }]);
  assert.equal(parseCsv('hello,world\n1,2', {}).status, 'unsupported');
  assert.equal(parseCsv('', {}).status, 'unsupported');
});

test('SBI, Axis and Kotak column sets', () => {
  const sbi = ok(parseCsv([
    'Account Number\t:\t_00000000009876', 'IFS Code\t:\tSBIN0000000', '',
    'Txn Date\tValue Date\tDescription\tRef No./Cheque No.\tDebit\tCredit\tBalance',
    '1 Apr 2024\t1 Apr 2024\tTO TRANSFER-UPI/DR/400000000001/RAVI TES/SBIN/ravi.test/Payment--\tTRANSFER TO 0000000000000\t250.00\t \t9,750.00',
    '2 Apr 2024\t2 Apr 2024\tBY TRANSFER-NEFT*HDFC0000000*N000000000000001*ACME WIDGETS LTD--\t\t \t1,000.00\t10,750.00',
  ].join('\n'), {}));
  assert.deepEqual([sbi.bank, sbi.last4, sbi.reconciled], ['SBI', '9876', true]);
  assert.deepEqual(sbi.txns.map((t) => [t.date, t.amountPaise, t.direction, t.merchant]),
    [['2024-04-01', 25000, 'debit', 'Transfer to person'], ['2024-04-02', 100000, 'credit', 'Acme Widgets']]);

  const axis = (closing: string) => ok(parseCsv([
    'Statement of Axis Bank Account No :900000000004321 for the period (From : 01-04-2024 To : 30-04-2024)', '',
    'Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL', ',,OPENING BALANCE,,,100.00,', '05-04-2024,-,UPI/P2M/400000000001/BLINKIT /Axis Bank/UPI, 150.50, ,-50.50,000',
    '06-04-2024,-,UPI/P2A/400000000002/RAVI TESTW/SBIN/lunch, ,50.50,0.00,000', `,,CLOSING BALANCE,,,${closing},`,
  ].join('\n'), {}));
  const a = axis('0.00');
  assert.deepEqual([a.bank, a.last4, a.periodStart, a.periodEnd, a.reconciled], ['Axis', '4321', '2024-04-01', '2024-04-30', true]);
  assert.deepEqual(a.txns.map((t) => t.merchant), ['Blinkit', 'Transfer from person']);
  assert.equal(axis('0.01').reconciled, false);

  const kotak = ok(parseCsv([
    'Kotak Mahindra Bank', 'Sl. No.,Transaction Date,Value Date,Description,Chq / Ref No.,Amount,Dr / Cr,Balance,Dr / Cr',
    '1,01-04-2024,01-04-2024,UPI/OLA CABS/400000000001/UPI,UPI-1,"1,200.00",DR,"8,800.00",CR',
    '2,02-04-2024,02-04-2024,PCD/0000/MOTOROLA STORE/MUMBAI,1,"10,000.00",DR,"1,200.00",DR',
  ].join('\n'), {}));
  assert.deepEqual([kotak.bank, kotak.reconciled], ['Kotak', true]);
  assert.deepEqual(kotak.txns.map((t) => [t.merchant, t.category, t.direction]), [['Ola', 'Travel', 'debit'], ['Motorola', 'Shopping', 'debit']]);
});

test('Kotak PDF: one amount column with (Dr)/(Cr), heading only on the first page', () => {
  const at = (page: number, y: number, ...cells: [number, string][]) =>
    cells.flatMap(([x, s]) => s.split(' ').map((text, i, all) => ({ text, page, x: x + all.slice(0, i).join(' ').length * 4 + (i ? 4 : 0), y, w: text.length * 4, h: 8 })));
  const statement = (second: string) => ok(parsePdf([
    ...at(0, 40, [40, 'Kotak Mahindra Bank']), ...at(0, 100, [40, 'Date'], [100, 'Narration'], [280, 'Chq/Ref No'], [360, 'Withdrawal (Dr)/ Deposit (Cr)'], [520, 'Balance']),
    ...at(0, 120, [40, '01-04-2024'], [100, 'B/F'], [512, '500.00(Cr)']),
    ...at(0, 135, [40, '02-04-2024'], [100, 'UPI/JIOMART/400000000001/UPI'], [420, '100.00(Dr)'], [512, '400.00(Cr)']),
    ...at(1, 40, [40, '03-04-2024'], [100, 'Int.Pd:01-01-2024 to 31-03-2024'], [428, '5.00(Cr)'], [512, second]),
    ...at(1, 60, [40, 'Statement generated on 04-04-2024 by nobody at all in particular']),
  ], {}));
  const s = statement('405.00(Cr)');
  assert.deepEqual([s.bank, s.reconciled], ['Kotak', true]);
  assert.deepEqual(s.txns.map((t) => [t.date, t.amountPaise, t.direction, t.merchant]),
    [['2024-04-02', 10000, 'debit', 'JioMart'], ['2024-04-03', 500, 'credit', 'Interest']]);
  assert.equal(statement('404.00(Cr)').reconciled, false);
});

test('unknown layouts are refused with a reason that quotes nothing', () => {
  const word = (text: string, x: number): PdfWord => ({ text, page: 0, x, y: 10, w: 40, h: 8 });
  for (const text of [['SECRETNAME', 'nothing'], ['ICICI', 'credit', 'card', 'SECRETNAME'], ['HDFC', 'credit', 'card', 'SECRETNAME']]) {
    const r = parsePdf(text.map((t, i) => word(t, i * 50)), {});
    assert.equal(r.status, 'unsupported');
    assert.ok(!JSON.stringify(r).includes('SECRETNAME'));
  }
});

test('the picked file is deleted after reading, but kept while a password is being asked for', async () => {
  const deleted: string[] = [];
  let next: unknown;
  let swept = 0;
  Object.assign(globalThis, { fakes: {
    clearPickedFiles: () => { swept++; },
    local: { salt: () => 'salt' },
    extractPdf: async () => { if (next instanceof Error) throw next; return next; },
    File: class {
      uri: string;
      constructor(uri: string) { this.uri = uri; }
      bytes() { return Promise.resolve(new Uint8Array(readFileSync(fixture('icici.csv')))); }
      delete() { deleted.push(this.uri); }
    },
  } });
  const stub = (...names: string[]) => `data:text/javascript,export const { ${names.join(', ')} } = globalThis.fakes;`;
  const hooks = registerHooks({
    resolve: (specifier, context, nextResolve) =>
      specifier === 'expo-file-system' ? { url: stub('File'), shortCircuit: true }
        : specifier.endsWith('modules/pdf-text') ? { url: stub('extractPdf', 'clearPickedFiles'), shortCircuit: true }
          : specifier.endsWith('local.ts') ? { url: stub('local'), shortCircuit: true } : nextResolve(specifier, context),
  });
  const { readStatement, discardStatement } = await import('../src/statement/index.ts');
  hooks.deregister();

  const read = async (name: string, result?: unknown) => {
    next = result;
    deleted.length = swept = 0;
    const r = await readStatement({ uri: `file:///cache/${name}`, name }, undefined, {});
    assert.equal(swept, deleted.length); // iOS's own copy goes at the same time
    return [r.status, deleted.length];
  };
  assert.deepEqual(await read('a.pdf', { status: 'needs_password' }), ['needs_password', 0]);
  assert.deepEqual(await read('a.pdf', { status: 'wrong_password' }), ['wrong_password', 0]);
  assert.deepEqual(await read('a.PDF', { status: 'ok', words }), ['ok', 1]);
  assert.deepEqual(await read('a.pdf', { status: 'unreadable' }), ['unsupported', 1]);
  assert.deepEqual(await read('a.pdf', new Error('boom')), ['unsupported', 1]);
  assert.deepEqual(await read('a.csv'), ['ok', 1]);
  assert.deepEqual(await read('a.xls'), ['unsupported', 1]);
  deleted.length = 0;
  discardStatement('file:///cache/a.pdf');
  assert.deepEqual(deleted, ['file:///cache/a.pdf']);
});
