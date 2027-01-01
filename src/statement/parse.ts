// Statement text -> transactions. Pure: no files, no network, no React Native. Money is integer paise throughout.
import type { Bank } from '../contract.ts';
import { categorize } from './categorize.ts';
import { merchantFrom } from './redact.ts';
import type { MerchantRules, ParsedTxn, PdfWord, ReadResult } from './types.ts';

type Side = ParsedTxn['direction'];
type Money = { paise: number; side: Side | null };
type Role = 'date' | 'valueDate' | 'text' | 'ref' | 'debit' | 'credit' | 'amount' | 'balance';
/** `date` is null when the cell looked like a date but is not one. */
type Row = { date: string | null; lines: string[] } & { [K in 'debit' | 'credit' | 'amount' | 'balance']?: Money };
type Table = { rows: Row[]; opening: number | null; closing: number | null; /** lines that were not understood */ problems: number };

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
const DATE = /^(\d{1,2})[-/. ](\d{1,2}|[a-z]{3,9})[-/. ,']{1,2}(\d{4}|\d{2})(?=$|[\s|,])/i;
const OPENING = /opening bal|\bb\/f\b|brought forward/i;
const CLOSING = /closing bal/i;
const TOTALS = /\bc\/f\b|carried forward|\btotals?\b|\bsub ?total\b|\bbalance\b/i;

function isoDate(s: string): string | null {
  const m = DATE.exec(s);
  if (!m) return null;
  const month = /\d/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
  const date = new Date(Date.UTC(Number(m[3]) + (m[3].length === 2 ? 2000 : 0), month - 1, Number(m[1])));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === Number(m[1]) ? date.toISOString().slice(0, 10) : null;
}

function money(s: string, loose = false): Money | null {
  const m = /^([+-]?)(?:₹|rs\.?|inr)?\s*([+-]?)(\d[\d,]*)(?:\.(\d{1,2}))?(-?)\s*\(?(cr|dr)?\.?\)?$/i.exec(s.trim());
  if (!m || (!loose && m[4]?.length !== 2)) return null;
  const paise = Number(m[3].replaceAll(',', '')) * 100 + Number((m[4] ?? '').padEnd(2, '0'));
  if (!Number.isSafeInteger(paise)) return null;
  return { paise: [m[1], m[2], m[5]].includes('-') ? -paise : paise, side: m[6] ? (/c/i.test(m[6]) ? 'credit' : 'debit') : null };
}
const signedBalance = (m: Money) => (m.side === 'debit' ? -m.paise : m.paise); // "Dr" balance = overdrawn

function roleOf(heading: string): Role | null {
  const h = heading.toLowerCase();
  const out = /withdraw|debit|\bdr\b/.test(h);
  const into = /deposit|credit|\bcr\b/.test(h);
  if (/\bbal(?:ance)?\b/.test(h)) return 'balance';
  if (/^value/.test(h)) return 'valueDate';
  if (/\bdate\b/.test(h)) return 'date';
  if (/narration|description|particulars|remarks|details/.test(h)) return 'text';
  if (/chq|cheque|\bref/.test(h)) return 'ref';
  if (out !== into) return out ? 'debit' : 'credit';
  return out || /\bamount\b|\bamt\b/.test(h) ? 'amount' : null;
}
const isTable = (roles: (Role | null)[]) =>
  (roles.includes('date') || roles.includes('valueDate')) && (roles.includes('amount') || (roles.includes('debit') && roles.includes('credit')));

// ---- From rows to a statement -------------------------------------------------------------------------------------

type Draft = { date: string; amountPaise: number; direction: Side; lines: string[] };

/** Direction from the change in balance, checked against the column; then opening + credits - debits must equal closing. */
function settle({ rows, opening, closing, problems }: Table): { txns: Draft[]; reconciled: boolean } {
  const amountOf = (r: Row) => [r.debit, r.credit, r.amount].filter((m) => m && m.paise !== 0);
  const breaks = (rs: Row[]) => rs.filter((r, i) => {
    const before = rs[i - 1]?.balance;
    return before && r.balance && Math.abs(signedBalance(r.balance) - signedBalance(before)) !== Math.abs(amountOf(r)[0]?.paise ?? 0);
  }).length;
  const newestFirst = [...rows].reverse();
  const fewer = breaks(newestFirst) - breaks(rows) || (newestFirst[0]?.date ?? '').localeCompare(rows[0]?.date ?? '');
  const ordered = fewer < 0 ? newestFirst : rows;

  let ok = problems === 0;
  let start = opening;
  let running = opening;
  const txns: Draft[] = [];
  for (const r of ordered) {
    const amounts = amountOf(r);
    const printed = r.balance ? signedBalance(r.balance) : null;
    if (!amounts.length && [r.debit, r.credit, r.amount].some(Boolean)) { // an explicit zero: nothing moved
      if (printed !== null && running !== null && printed !== running) ok = false;
      running = printed ?? running;
      continue;
    }
    if (amounts.length !== 1 || !r.date || amounts[0]!.paise < 0) {
      ok = false;
      running = printed ?? null;
      continue;
    }
    const amountPaise = amounts[0]!.paise;
    const column: Side | null = r.debit?.paise ? 'debit' : r.credit?.paise ? 'credit' : r.amount!.side;
    const change = printed !== null && running !== null ? printed - running : null;
    const byBalance: Side | null = change !== null && Math.abs(change) === amountPaise ? (change < 0 ? 'debit' : 'credit') : null;
    if ((change !== null && !byBalance) || (byBalance && column && byBalance !== column)) ok = false;
    const direction = byBalance ?? column;
    if (!direction) {
      ok = false;
      running = printed ?? null;
      continue;
    }
    const signed = direction === 'credit' ? amountPaise : -amountPaise;
    // Without a printed opening balance, the first row's balance implies it.
    if (start === null && !txns.length && printed !== null) start = printed - signed;
    running = printed ?? (running === null ? null : running + signed);
    txns.push({ date: r.date, amountPaise, direction, lines: r.lines });
  }
  const total = txns.reduce((sum, t) => sum + (t.direction === 'credit' ? t.amountPaise : -t.amountPaise), 0);
  const end = closing ?? running;
  return { txns, reconciled: ok && start !== null && end !== null && start + total === end };
}

type Found = { bank: Bank; last4: string | null; holder: string; period: [string, string] | null; cardStatement?: boolean };

function finish(drafts: Draft[], reconciled: boolean, found: Found, rules: MerchantRules): ReadResult {
  if (!drafts.length) return { status: 'unsupported', reason: 'No transactions were found in this statement.' };
  const seen = new Map<string, number>();
  const txns = drafts.map(({ date, amountPaise, direction, lines }): ParsedTxn => {
    const key = `${date}|${amountPaise}|${direction}`;
    const seq = seen.get(key) ?? 0;
    seen.set(key, seq + 1);
    const narration = lines.filter(Boolean).join('\n');
    const merchant = merchantFrom(narration, direction, found);
    return { date, amountPaise, direction, seq, merchant, category: categorize(merchant, narration.replace(/\n/g, ' '), direction, rules) };
  });
  const dates = [...txns.map((t) => t.date), ...(found.period ?? [])].sort();
  return {
    status: 'ok',
    statement: { bank: found.bank, last4: found.last4, periodStart: dates[0], periodEnd: dates[dates.length - 1], reconciled, txns },
  };
}

const NAMES: [Bank, RegExp, RegExp][] = [
  ['HDFC', /\bHDFC0\w{6}\b/, /\bHDFC ?Bank/i], ['ICICI', /\bICIC0\w{6}\b/, /\bICICI ?Bank/i],
  ['SBI', /\bSBIN0\w{6}\b/, /State Bank of India|\bSBI\b/i], ['Axis', /\bUTIB0\w{6}\b/, /\bAxis ?Bank/i], ['Kotak', /\bKKBK0\w{6}\b/, /\bKotak\b/i],
];
/** `about` must leave out the transactions, which name other people's banks. */
function describe(about: string): Found {
  const bank = (NAMES.find(([, ifsc]) => ifsc.test(about)) ?? NAMES.find(([, , name]) => name.test(about)))?.[0] ?? 'Other';
  const account = /(?:a\/?c(?:count)?|card)\s*(?:no|number|num)\b[\s.:_-]*([\dx*][\dx* ]{6,}\d)/i.exec(about)?.[1];
  const day = String.raw`(\d{1,2}[-/. ](?:\d{1,2}|[a-z]{3,9})[-/. ,']{1,2}\d{2,4})`;
  const range = new RegExp(String.raw`(?:from|period|between|statement)\b[^\n]{0,40}?${day}\s*(?:to|-|–|till|and)[\s:]*${day}`, 'i')
    .exec(about.replace(/\t/g, ' ').replace(/\bto\s*:/gi, 'to '));
  const [from, to] = [isoDate(range?.[1] ?? ''), isoDate(range?.[2] ?? '')];
  return {
    bank, last4: /\d{4}$/.exec(account ?? '')?.[0] ?? null,
    holder: /^\s*(?:mr|mrs|ms|miss|dr)\b\.? *([a-z][a-z. ]+)/im.exec(about)?.[1].trim() ?? '',
    period: from && to && from <= to ? [from, to] : null,
  };
}

// ---- PDF ----------------------------------------------------------------------------------------------------------

type Line = { page: number; y: number; h: number; words: PdfWord[]; text: string };
type Column = { x: number; r: number; role: Role | null };

function toLines(words: PdfWord[]): Line[] {
  const middle = (w: PdfWord) => w.y + w.h / 2;
  const groups: PdfWord[][] = [];
  for (const w of [...words].sort((a, b) => a.page - b.page || middle(a) - middle(b))) {
    const group = groups.at(-1);
    if (group && group[0].page === w.page && middle(w) - middle(group[0]) < 0.5 * Math.max(w.h, group[0].h)) group.push(w);
    else groups.push([w]);
  }
  return groups.map((group) => {
    const line: PdfWord[] = [];
    for (const w of group.sort((a, b) => a.x - b.x)) {
      const last = line.at(-1);
      // "1,234.00 Cr" is one value.
      if (last && /^\(?(?:cr|dr)\.?\)?$/i.test(w.text) && money(last.text) && w.x - (last.x + last.w) < 2 * w.h) {
        line[line.length - 1] = { ...last, text: last.text + w.text, w: w.x + w.w - last.x };
      } else line.push(w);
    }
    // A tab marks a wide gap, so that side-by-side blocks in the heading stay apart.
    const text = line.map((w, i) => (i ? (w.x - line[i - 1].x - line[i - 1].w > 2 * w.h ? '\t' : ' ') : '') + w.text).join('');
    return { page: group[0].page, y: middle(group[0]), h: group[0].h, words: line, text };
  });
}

const HEADING = /^(?:date|txn|tran|transaction|posting|post|value|dt|dat|narration|description|particulars|remarks|details|chq|cheque|ref|reference|no|number|withdrawals?|deposits?|debits?|credits?|dr|cr|amount|amt|balance|bal|closing|running|inr|rs|in|s|sl|sr|serial|mode|type|init|br|branch|code|id|and|)$/;
const isHeading = (l: Line) => l.words.every((w) => w.text.toLowerCase().split(/[^a-z\d]+/).every((part) => HEADING.test(part)));

/** Column headings printed on one to `max` lines starting at `lines[i]`. */
function headerAt(lines: Line[], i: number, max = 4): { columns: Column[]; next: number } | null {
  let next = i;
  while (next < lines.length && next < i + max && lines[next].page === lines[i].page && isHeading(lines[next])
    && (next === i || lines[next].y - lines[next - 1].y < 2.5 * lines[i].h)) next++;
  const groups: { x: number; r: number; words: PdfWord[] }[] = [];
  for (const w of lines.slice(i, next).flatMap((l) => l.words).sort((a, b) => a.x - b.x)) {
    const last = groups.at(-1);
    if (last && w.x <= last.r + 0.7 * w.h) {
      last.words.push(w);
      last.r = Math.max(last.r, w.x + w.w);
    } else groups.push({ x: w.x, r: w.x + w.w, words: [w] });
  }
  const columns = groups.map((g) => ({
    x: g.x, r: g.r, role: roleOf(g.words.sort((a, b) => (Math.abs(a.y - b.y) > a.h / 2 ? a.y - b.y : a.x - b.x)).map((w) => w.text).join(' ')),
  }));
  const roles = columns.map((c) => c.role);
  return isTable(roles) && roles.includes('balance') ? { columns, next } : null;
}

/** Headings may be centred over left- or right-aligned values, so the closest of the three alignments counts. */
const offset = (w: { x: number; w: number }, c: Column) =>
  Math.min(Math.abs(w.x - c.x), Math.abs(w.x + w.w - c.r), Math.abs(w.x + w.w / 2 - (c.x + c.r) / 2));

function datesIn(line: Line) {
  const found: { first: number; last: number; x: number; w: number; iso: string | null }[] = [];
  for (let i = 0; i < line.words.length; i++) {
    for (const n of [1, 2, 3]) {
      const part = line.words.slice(i, i + n);
      if (part.length < n || !DATE.test(part.map((w) => w.text).join(' '))) continue;
      const end = part[n - 1];
      found.push({ first: i, last: i + n - 1, x: part[0].x, w: end.x + end.w - part[0].x, iso: isoDate(part.map((w) => w.text).join(' ')) });
      i += n - 1;
      break;
    }
  }
  return found;
}

function readTable(lines: Line[]): (Table & { about: string }) | null {
  const table: Table = { rows: [], opening: null, closing: null, problems: 0 };
  const about: string[] = [];
  let columns: Column[] | null = null;
  let dateX: number | null = null; // where transaction dates start, learned from the first row
  let textX = 0;
  let centred: boolean | null = null; // narration also printed above its date (ICICI); learned from the first row
  let inTable = false;
  // Narration lines since the last row, waiting to be shared out between that row and the next one.
  let pending: Line[] = [];
  let last: { row: Row; y: number; page: number } | null = null;

  const textOf = (l: Line) => l.words.map((w) => w.text).join(' ');
  const share = (next?: { row: Row; y: number; page: number }) => {
    const page = next?.page ?? pending[0]?.page;
    const here = last && last.page === page ? last : null;
    let split = pending.length;
    if (next && !here && (centred || !last)) split = 0;
    else if (next && here && pending.length) {
      const ys = [here.y, ...pending.map((l) => l.y), next.y];
      const gaps = ys.slice(1).map((y, i) => y - ys[i]);
      const widest = gaps.indexOf(Math.max(...gaps));
      if (gaps[widest] > 1.2 * Math.min(...gaps)) split = widest;
    }
    let y = here?.y ?? pending[0]?.y ?? 0;
    for (const l of pending.slice(0, split)) {
      if (l.y - y > 2.2 * l.h) break; // a footer, not a wrapped line
      last?.row.lines.push(textOf(l));
      y = l.y;
    }
    next?.row.lines.unshift(...pending.slice(split).map(textOf));
    pending = [];
  };

  let headingLines: number | undefined; // later pages repeat it as is; the line below may be a wrapped "BALANCE"
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const newPage = i === 0 || lines[i - 1].page !== line.page;
    if (newPage && columns) {
      // Pages that repeat the heading start there; others continue from the top.
      let again = i;
      while (again < lines.length && lines[again].page === line.page && !headerAt(lines, again)) again++;
      inTable = inTable && !(again < lines.length && lines[again].page === line.page);
    }
    const header = headerAt(lines, i, headingLines);
    if (header) {
      headingLines = header.next - i;
      columns = header.columns;
      inTable = true;
      i = header.next - 1;
      continue;
    }
    if (inTable && /statement summary|end of (?:the )?statement/i.test(line.text)) inTable = false;
    if (!inTable || !columns) {
      about.push(line.text);
      continue;
    }

    const cols = columns;
    const near = (x: { x: number; w: number }) => cols.reduce((a, b) => (offset(x, b) < offset(x, a) ? b : a));
    const row: Row = { date: null, lines: [] };
    const used = new Set<PdfWord>();
    const distance: Partial<Record<Role, number>> = {};
    for (const w of line.words) {
      const value = money(w.text);
      const col = near(w);
      const role = col.role;
      if (!value || (role !== 'debit' && role !== 'credit' && role !== 'amount' && role !== 'balance')) continue;
      if (offset(w, col) > 30 || offset(w, col) >= (distance[role] ?? Infinity)) continue;
      distance[role] = offset(w, col);
      for (const u of used) if (near(u).role === role) used.delete(u);
      used.add(w);
      row[role] = value;
    }
    const amounts = Boolean(row.debit || row.credit || row.amount);
    const hasMoney = amounts || Boolean(row.balance);

    const isRef = (w: PdfWord) => /\d|^\W+$/.test(w.text) && near(w).role === 'ref' && offset(w, near(w)) < 15;
    const textAt = cols.findIndex((c) => c.role === 'text');
    const limit = textAt >= 0 && cols[textAt + 1] ? cols[textAt + 1].x - 8 : Infinity; // where the next column starts
    const inText = (w: PdfWord) => w.x < limit && !isRef(w);

    const dates = datesIn(line);
    const dateColumns = cols.filter((c) => c.role === 'date' || c.role === 'valueDate');
    const main = dateColumns.find((c) => c.role === 'date') ?? dateColumns[0];
    const date = dates.find((d) => (dateX === null ? hasMoney && offset(d, main) < 20 : Math.abs(d.x - dateX) < 12));

    if (!amounts && (date || row.balance) && (OPENING.test(line.text) || CLOSING.test(line.text))) {
      if (!row.balance) table.problems++;
      else if (OPENING.test(line.text)) table.opening ??= signedBalance(row.balance);
      else table.closing = signedBalance(row.balance);
      continue;
    }
    if (date) {
      dateX ??= date.x;
      const words = line.words.filter((w, n) => n > date.last && !used.has(w) && inText(w)
        && !dates.some((d) => d !== date && n >= d.first && n <= d.last && dateColumns.some((c) => offset(d, c) < 20)));
      if (words.length) textX = words[0].x;
      row.date = date.iso;
      row.lines = [words.map((w) => w.text).join(' ')];
      if (!hasMoney) table.problems++;
      centred ??= pending.length > 0;
      const entry = { row, y: line.y, page: line.page };
      share(entry);
      table.rows.push(row);
      last = entry;
      continue;
    }
    if (hasMoney) {
      // An amount with no date beside it: a total, or a transaction we cannot place.
      if (!OPENING.test(line.text) && !CLOSING.test(line.text) && !TOTALS.test(line.text)) table.problems++;
      continue;
    }
    const words = line.words.filter((w) => !isRef(w));
    const left = last ? textX - 4 : dateColumns.reduce((x, c) => Math.max(x, c.r), 0) - 15;
    if (words.length && words.every((w) => w.x >= left && inText(w))) pending.push({ ...line, words });
    else about.push(line.text);
  }
  share();
  return columns && { ...table, about: about.join('\n') };
}

/** HDFC prints its own totals: opening, Dr count, Cr count, debits, credits, closing. */
function checkSummary(lines: Line[], table: Table) {
  const at = lines.findIndex((l) => /opening bal/i.test(l.text) && /dr count/i.test(l.text));
  if (at < 0) return;
  const line = lines.slice(at + 1, at + 4).find((l) => l.words.filter((w) => money(w.text)).length === 4);
  const values = line?.words.flatMap((w) => money(w.text) ?? []) ?? [];
  const counts = line?.words.filter((w) => /^\d+$/.test(w.text)).map((w) => Number(w.text)) ?? [];
  if (values.length !== 4 || counts.length !== 2) {
    table.problems++;
    return;
  }
  table.opening = signedBalance(values[0]);
  table.closing = signedBalance(values[3]);
  return { debits: values[1].paise, credits: values[2].paise, debitCount: counts[0], creditCount: counts[1] };
}

const sumOf = (txns: Draft[], side: Side) => txns.reduce((sum, t) => sum + (t.direction === side ? t.amountPaise : 0), 0);

/** HDFC credit card. There is no running balance, so it is only accepted when its printed totals match the rows exactly. */
function readCard(lines: Line[], rules: MerchantRules): ReadResult {
  const failed: ReadResult = { status: 'unsupported', reason: "This credit card statement's totals could not be matched to its transactions, so nothing was read from it." };
  const at = lines.findIndex((l) => /payments?\s*\/?\s*credits/i.test(l.text));
  const totals = lines.slice(at + 1, at + 7)
    .map((l) => [...l.text.matchAll(/(?:^|[\sC₹])(\d[\d,]*\.\d\d)(?=\s|$)/g)].map((m) => money(m[1])!.paise))
    .find((found) => found.length >= 5);
  if (at < 0 || !totals) return failed;
  const [opening, payments, purchases, charges, due] = totals;

  const txns: Draft[] = [];
  const about: string[] = [];
  for (const l of lines) {
    const m = /^(\d\d\/\d\d\/\d{4})\s*\|?\s*(?:\d\d:\d\d(?::\d\d)?\s+)?(.*?)\s*(\+\s*)?[C₹]?\s*(?<![\d,.])(\d[\d,]*\.\d\d)\s*(Cr)?(?:\s+\S)?$/i.exec(l.text.replace(/\t/g, ' '));
    const date = m && isoDate(m[1]);
    const amountPaise = m ? money(m[4])!.paise : 0;
    if (!m || !date || !amountPaise || !/[a-z]{2}/i.test(m[2])) about.push(l.text);
    else txns.push({ date, amountPaise, direction: m[3] || m[5] ? 'credit' : 'debit', lines: [m[2].replace(/[+-]?\s*\d+\s*$/, '')] });
  }
  const debits = sumOf(txns, 'debit');
  if (sumOf(txns, 'credit') !== payments || ![purchases, purchases + charges].includes(debits)) return failed;
  return finish(txns, opening - payments + purchases + charges === due && debits === purchases + charges, { ...describe(about.join('\n')), cardStatement: true }, rules);
}

export function parsePdf(words: PdfWord[], rules: MerchantRules): ReadResult {
  const lines = toLines(words);
  const table = readTable(lines);
  if (!table) {
    const text = lines.map((l) => l.text).join('\n');
    if (/credit card/i.test(text)) {
      return /HDFC/i.test(text) ? readCard(lines, rules) : { status: 'unsupported', reason: 'Only HDFC credit card statements can be read so far.' };
    }
    return { status: 'unsupported', reason: 'No table with dates, amounts and a balance was found in this PDF.' };
  }
  const totals = checkSummary(lines, table);
  const { txns, reconciled } = settle(table);
  const matches = !totals || (sumOf(txns, 'debit') === totals.debits && sumOf(txns, 'credit') === totals.credits
    && txns.filter((t) => t.direction === 'debit').length === totals.debitCount
    && txns.filter((t) => t.direction === 'credit').length === totals.creditCount);
  return finish(txns, reconciled && matches, describe(table.about), rules);
}

// ---- CSV ----------------------------------------------------------------------------------------------------------

function cells(text: string, separator: string): string[][] {
  const rows: string[][] = [[]];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') cell += text[++i];
      else quoted = false;
    } else if (c === '"' && !cell.trim()) {
      quoted = true;
      cell = '';
    } else if (c === separator || c === '\n') {
      rows[rows.length - 1].push(cell.trim());
      cell = '';
      if (c === '\n') rows.push([]);
    } else cell += c;
  }
  rows[rows.length - 1].push(cell.trim());
  return rows;
}

export function parseCsv(text: string, rules: MerchantRules): ReadResult {
  const plain = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (const separator of [',', '\t', ';', '|']) {
    const all = cells(plain, separator);
    const at = all.findIndex((r) => isTable(r.map(roleOf)));
    if (at < 0) continue;
    const heading = all[at];
    // A separate "Dr / Cr" column belongs to the value before it.
    const flag = heading.map((h, i) => i > 0 && /^dr\s*\/\s*cr$|^cr\s*\/\s*dr$|^type$/i.test(h) && ['amount', 'balance'].includes(roleOf(heading[i - 1]) ?? ''));
    const roles = heading.map((h, i) => (flag[i] ? null : roleOf(h)));
    const textAt = roles.indexOf('text');
    const dateAt = roles.includes('date') ? roles.indexOf('date') : roles.indexOf('valueDate');
    const table: Table = { rows: [], opening: null, closing: null, problems: 0 };
    const about = [...all.slice(0, at).map((r) => r.join(' ').trim())];
    for (const raw of all.slice(at + 1)) {
      let r = raw;
      while (r.length > heading.length && !r[r.length - 1]) r = r.slice(0, -1);
      const extra = r.length - heading.length;
      const shifted = extra > 0 && r.slice(heading.length).some(Boolean);
      // HDFC does not quote narrations that contain commas.
      if (shifted && textAt >= 0) r = [...r.slice(0, textAt), r.slice(textAt, textAt + extra + 1).join(' '), ...r.slice(textAt + extra + 1)];
      const row: Row = { date: null, lines: [r[textAt] ?? ''] };
      let unread = false;
      roles.forEach((role, i) => {
        if (role !== 'debit' && role !== 'credit' && role !== 'amount' && role !== 'balance') return;
        const value = money((r[i] ?? '') + (flag[i + 1] ? r[i + 1] ?? '' : ''), true);
        if (value) row[role] = value;
        else if (/\d/.test(r[i] ?? '')) unread = true;
      });
      const line = r.join(' ');
      const hasMoney = Boolean(row.debit || row.credit || row.amount || row.balance);
      const looksDated = DATE.test(r[dateAt] ?? '');
      if (!(row.debit?.paise || row.credit?.paise || row.amount?.paise) && (OPENING.test(line) || CLOSING.test(line))) {
        if (!row.balance) table.problems++;
        else if (OPENING.test(line)) table.opening ??= signedBalance(row.balance);
        else table.closing = signedBalance(row.balance);
      } else if (looksDated) {
        row.date = isoDate(r[dateAt]);
        if (unread || !hasMoney) table.problems++;
        table.rows.push(row);
      } else if ((hasMoney || (unread && r.length >= heading.length)) && (/\d/.test(r[dateAt] ?? '') || !TOTALS.test(line))) table.problems++;
      else about.push(line);
    }
    const found = describe(about.join('\n'));
    // HDFC's own download has no bank name in it, but its headings are distinctive.
    if (found.bank === 'Other' && /narration/i.test(heading.join()) && /value dat/i.test(heading.join()) && /closing balance/i.test(heading.join())) found.bank = 'HDFC';
    const { txns, reconciled } = settle(table);
    return finish(txns, reconciled, found, rules);
  }
  return { status: 'unsupported', reason: 'No row with column names such as Date, Narration and Balance was found in this file.' };
}
