// Raw narration -> a name that is safe to keep. This is an allowlist: the result is a known merchant's name, a fixed
// label, or the letters-only name of something that calls itself a business.
// ponytail: card purchases keep the shop's printed name unchecked, so a sole trader's own name can show. It stays on
// the phone; require isBusiness(text) there if that ever matters more than knowing where you paid.
import { AUTOMATIC, GATEWAYS, GENERIC, isBusiness, kindOf, knownMerchant, saysFund } from './categorize.ts';
import type { ParsedTxn } from './types.ts';

const normal = (s: string) => s.normalize('NFKC').replace(/\p{Cf}/gu, '');

/** Account, card (also masked), Aadhaar, PAN, IFSC, phone, reference and customer numbers, emails and UPI handles. */
export function hasSensitive(text: string): boolean {
  const t = normal(text);
  return [
    /@/,
    /\p{Nd}(?:[\s\-–—./,_()+]*\p{Nd}){3}/u, // four digits, however they are spaced
    /[x*•#]{2,}[\s-]*\p{Nd}|\p{Nd}[\s-]*[x*•#]{2,}/iu, // masked numbers
    /\b[a-z]{4}0[a-z0-9]{6}\b/i, // IFSC
    /\b(?=\w*[a-z])(?=(?:\w*\d){3})\w{6,}\b/i, // mixed codes: PAN, customer IDs, references
  ].some((pattern) => pattern.test(t));
}

// Words that describe the payment, not who was paid.
const NOISE = /^(?:pos|pcd|vps|vsi|vin|ips|ecom|pur|purchase|me|dc|si|debit|credit|card|txn|ref|no|dr|cr|by|to|via|upi|neft|imps|rtgs|n?ach|ecs|tp|d|c|bil|onl|billpay|ib|www|com|in|ind|pvt|private|ltd|limited|llp|inc|m|ms)$/i;

/** Letters only, so no kind of number, ID or handle can come through. */
function display(text: string): string | null {
  const words = text
    .replace(/\S*\s*@\s*\S*/g, ' ')
    .split(/[\s\-/:*|,()]+/)
    .filter((w) => /^[\p{L}&'.]{1,20}$/u.test(w) && !/^x{2,}$|\p{L}\.\p{L}/iu.test(w) && !NOISE.test(w.replace(/\./g, '')))
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
  let name = '';
  for (const w of words) if (`${name} ${w}`.trim().length <= 30) name = `${name} ${w}`.trim(); else break;
  return name.replace(/[^\p{L}]/gu, '').length >= 3 ? name : null;
}

const CARD_BILL = /\bcredit ?card|\bcc ?(?:pay\w*|bill\w*)|\bautopay\b|\bbillpay dr-hdfc(?!mf)\w{2}\b|^cc [x\d]/i;
const SELF = /(?:^|[-/ ])(?:self|own ?(?:a\/?c|acc(?:ount)?|acct))(?: ?(?:transfer|trf|tfr|a\/?c|account))?\s*(?:$|[-/])/i;

function identify(raw: string, direction: ParsedTxn['direction'], holder: string, cardStatement: boolean): string {
  const credit = direction === 'credit';
  const person = credit ? 'Transfer from person' : 'Transfer to person';
  const text = raw.replace(/^[\s/:-]+/, '')
    .replace(/^(?:rev(?:ersal)?|refund|rvsl|crv)[\s:/-]+/i, '')
    .replace(/^(?:(?:to|by) transfer|wdl tfr|dep tfr)[\s:/-]*/i, '');
  const head = text.slice(0, 25);
  const names = holder.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
  const isHolder = (s: string) => {
    const found = s.toLowerCase().split(/[^a-z]+/);
    return names.length > 1 && [names[0], names[names.length - 1]].every((n) => found.includes(n));
  };
  const payeeName = (payee: string, handle = '') => {
    if (SELF.test(text) || isHolder(payee)) return 'Own account transfer';
    if (CARD_BILL.test(payee)) return 'Credit card payment';
    const known = knownMerchant(payee, true) ?? knownMerchant(handle.split('@')[0], true);
    const gateway = known !== null && GATEWAYS.includes(known);
    if (known && !gateway) return known;
    const business = !/^(?:mr|mrs|miss|smt|kum|kumari)\b/i.test(payee) && isBusiness(payee);
    // An app writes the note on these. On a payment to a person the sender does, so there it proves nothing.
    if (!credit && (gateway || AUTOMATIC.test(text) || (business && !kindOf(payee)))) {
      const fund = knownMerchant(text, true, 'Investments');
      if (fund) return fund;
    }
    if (!credit && !business && saysFund(text, gateway || undefined)) return 'Mutual fund';
    if (known) return known;
    if (business) return display(payee) ?? person;
    return credit && /\b(?:salary|payroll)\b/i.test(text) ? 'Salary' : person;
  };

  if (cardStatement && credit && (CARD_BILL.test(text) || /\bpayment\b|\btransfer\b|\bpmt\b|thank you/i.test(text))) return 'Credit card payment';
  if (/(?<!@)\bupi\b/i.test(head) && !/^(?:pos|mmt|mps|imps|neft|rtgs)\b/i.test(text)) {
    // HDFC: UPI-NAME-handle-IFSC-ref-note   SBI, Axis: UPI/DR|P2M/ref/NAME/bank/...   ICICI: UPI/NAME/handle/... or UPI/ref/note/handle/...
    const after = text.slice(text.search(/(?<!@)\bupi\b/i) + 3);
    const parts = after.split(/^\s*\//.test(after) ? '/' : '-').slice(1).map((s) => s.trim());
    const handle = parts.find((s) => s.includes('@')) ?? '';
    const typed = parts.some((s, i) => i < 2 && /^(?:dr|cr|p2[amp])$/i.test(s));
    while (parts.length && /^(?:dr|cr|p2[amp]|rev\w*|[\d ]+)$/i.test(parts[0])) parts.shift();
    // With a reference number first and no type, the next part is the sender's own note, which can name anyone.
    const noteFirst = !typed && /^[\s/-]*\d[\d\s]*[/-]/.test(after);
    const payee = parts[0] ?? '';
    const unclear = noteFirst || payee.includes('@') || (payee.match(/[-/]/g) ?? []).length > 1;
    return payeeName(unclear ? '' : payee, handle);
  } else if (!cardStatement && /\b(?:imps|neft|rtgs|tpt|ift|inft?|mmt|mps|ft|funds? ?(?:transfer|trf))\b/i.test(head)) {
    const parts = text.split(/[-/*:]/).map((s) => s.trim())
      .filter((s) => s && !/[\d@]/.test(s) && !/^(?:x+|(?:imps|neft|rtgs|tpt|ift|inft?|mmt|mps|ft|p2[amp]|cr|dr|ib|mb|to|by)(?: (?:cr|dr))?|ib funds transfer.*|funds? ?(?:transfer|trf).*)$/i.test(s));
    // ICICI prints the sender's note before the name, and transfers inside a bank have no fixed order: copy nothing.
    return payeeName(/^(?:mmt|mps)\b|\b(?:tpt|ift|inft?|ft|funds? ?(?:transfer|trf))\b/i.test(head) ? '' : parts[0] ?? '');
  }

  if (!cardStatement) {
    if (/^(?:atw|nwd|eaw|atm|nfs)\b|\batm ?(?:wdl?|cash|withdrawal)|\bcash ?(?:wdl|withdrawal)/i.test(text)) return 'ATM withdrawal';
    if (/\bcash ?dep|^by cash\b|\bcdm\b/i.test(text)) return 'Cash deposit';
    if (CARD_BILL.test(text)) return 'Credit card payment';
  }
  const known = knownMerchant(text);
  if (known) return !credit && GATEWAYS.includes(known) && saysFund(text) ? 'Mutual fund' : known;
  if (cardStatement || /\b(?:pos|pcd|vps|vsi|vin|ips|ecom|dc si|debit card|sbipo?[sg])\b/i.test(head)) {
    if (/\b(?:charges?|chrgs?|fees?|markup|gst|igst|cgst)\b/i.test(text)) return 'Bank charges';
    return (!isHolder(text) && display(text)) || 'Card purchase';
  }
  if (credit && /\b(?:salary|payroll)\b/i.test(text)) return 'Salary';
  if (credit && /\bdiv(?:idend)?\b/i.test(text)) return 'Dividend';
  const byBank = /\b(?:n?ach|ecs|bil|billpay)\b/i.test(head);
  const company = byBank && !isHolder(text) && display(text.split(/[-/]/).find((part) => isBusiness(part)) ?? '');
  if (company) return company;
  if (!credit && saysFund(text)) return 'Mutual fund';
  if (byBank) return credit ? 'Bank credit' : 'Automatic payment';
  if (SELF.test(text)) return 'Own account transfer';
  if (credit && /\bprin(?:cipal)?\b|redeem/i.test(text)) return 'Fixed deposit'; // the money itself, not only its interest
  if (/\b(?:fd|rd|fixed deposit|recurring deposit|sweep)\b/i.test(text) && !/\bint(?:erest)?\b/i.test(text)) return 'Fixed deposit';
  if (/\bint(?:erest)?\b/i.test(text)) return credit ? 'Interest' : 'Bank charges';
  if (/\b(?:emi|loan)\b/i.test(text)) return 'Loan EMI';
  if (/\b(?:chq|cheque|cts|micr|clg)\b/i.test(text)) return 'Cheque';
  if (/\b(?:charges?|chrgs?|chg|fees?|gst|amb|markup|penalty|tds)\b/i.test(text)) return 'Bank charges';
  return credit ? 'Bank credit' : 'Bank payment';
}

/**
 * @param narration printed lines separated by "\n"; banks break lines in the middle of words
 * @param holder account holder's name, used only to recognise transfers to themselves
 */
export function merchantFrom(narration: string, direction: ParsedTxn['direction'], { holder = '', cardStatement = false } = {}): string {
  // A PAN goes first, as a whole: dropping only its digits would leave its letters behind.
  const text = normal(narration)
    .replace(/[\w.+]*\n[\w.+]*(?=\s*@)/g, '') // an email or handle broken before its @
    .replace(/\b(?:[a-z][\s-]*){5}(?:\d[\s-]*){4}[a-z]\b/gi, (m) => (m.includes('-') ? '-' : ' '));
  // Both halves of a code broken over two lines are removed; "PRIVA" + "TE" becomes a word again.
  // ponytail: an unusual name broken inside a word keeps the gap ("Acme Widge Ts"); banks do not print a hyphen.
  const spaced = text.replace(/([^\s\-/:*|]*)\n([^\s\-/:*|]*)/g, (_, a, b) => (/@/.test(a + b) ? '@' : /\d/.test(a + b) ? ' ' : a && b && isBusiness(a + b) ? a + b : `${a} ${b}`));
  const names = [spaced, text.replace(/\n/g, '')].map((t) => identify(t, direction, holder, cardStatement));
  const name = names.find((n) => !GENERIC.includes(n) && n !== 'Mutual fund') ?? names.find((n) => !GENERIC.includes(n)) ?? names[0];
  return hasSensitive(name) ? (direction === 'credit' ? 'Bank credit' : 'Bank payment') : name;
}
