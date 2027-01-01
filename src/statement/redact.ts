// Raw narration -> a name that is safe to keep. This is an allowlist: the result is a known merchant's name, a fixed
// label, or the letters-only name of something that calls itself a business.
// ponytail: card purchases keep the shop's printed name unchecked, so a sole trader's own name can show. It stays on
// the phone; require isBusiness(text) there if that ever matters more than knowing where you paid.
import { AUTOMATIC, CARD_PAYMENT, GATEWAYS, GENERIC, isBusiness, kindOf, knownMerchant, saysFund } from './categorize.ts';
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

// Only what names a card: its number, "credit card", or the "total / minimum amount due" of a card's own standing order.
// "AutoPay" alone is how UPI collects every SIP and subscription, and BILLPAY DR-HDFC.. is also HDFC's insurer, broker and fund.
const CARD_BILL = /\bcredit ?ca(?:rds?|r)?\b(?! ?(?:fees?|annual|ch\w*g|late|int)\w*)|\bcc ?(?:pay(?:ment)?|bill(?:pay)?)\b|\bsi[- ][tm]ad\b|\bbillpay dr-\w+-\s*\d{4,6}[\dx*]*[x*]{2}|^cc [x\d]/i;
const CARD_HANDLE = /^(?:ccpay\.|cc\.\d|sbicard|aebc\d)/i;
/** UPI IDs that apps and gateways give to shops and never to people: a QR code on a counter, or an online checkout. */
const SHOP_HANDLE = /[-/](?:paytm(?:qr|[-.]?\d)|bharatpe|bpe\d|q\d{6,}@|gpay-|vyapar\.|pinelabs|eazypay|razorpay|rzp|payu|cashfree|billdesk|easebuzz|getepay|mswipe|ezetap|sbipmopad|ibkpos|boism)|\.(?:rzp|payu|cf|bdpg)\w*@|@(?:okbiz|valid)|\/p2m\//i;
const FEE = /\b(?:charges?|chrgs?|chgs?|penalty|(?:annual|late|joining) fees?)\b/i;
/** Kept in memory only, until classify.ts has used them. */
type Seen = { payee: string; note: string };
const SELF = /(?:^|[-/ ])(?:self|own ?(?:a\/?c|acc(?:ount)?|acct))(?: ?(?:transfer|trf|tfr|a\/?c|account))?\s*(?:$|[-/])/i;

function identify(raw: string, direction: ParsedTxn['direction'], holder: string, cardStatement: boolean, seen: Seen): string {
  const credit = direction === 'credit';
  const shop = SHOP_HANDLE.test(raw.replace(/\s/g, ''));
  const text = raw.replace(/^[\s/:-]+/, '')
    .replace(/^(?:rev(?:ersal)?|refund|rvsl|crv)[\s:/-]+/i, '')
    .replace(/^(?:(?:to|by) transfer|wdl tfr|dep tfr)[\s:/-]*/i, '');
  const head = text.slice(0, 25);
  const names = holder.toLowerCase().split(/[^a-z]+/).filter((w) => w.length > 2);
  const isHolder = (s: string) => {
    const found = s.toLowerCase().split(/[^a-z]+/);
    return names.length > 1 && [names[0], names[names.length - 1]].every((n) => found.includes(n));
  };
  const person = !shop ? (credit ? 'Transfer from person' : 'Transfer to person')
    : !credit ? (AUTOMATIC.test(text) ? 'Automatic payment' : 'Shop payment') : /\brefund/i.test(text) ? 'Shop payment' : 'Bank credit';
  const payeeName = (payee: string, handle = '') => {
    seen.payee = payee;
    if (isHolder(payee)) return 'Own account transfer';
    if (credit && /\bcash ?back\b|\brewards?\b/i.test(text)) return 'Cashback';
    if (CARD_BILL.test(payee) || CARD_HANDLE.test(handle)) return CARD_PAYMENT;
    const known = knownMerchant(payee, true) ?? knownMerchant(handle.split('@')[0], true);
    const gateway = known !== null && GATEWAYS.includes(known);
    if (known && !gateway) return (!credit && known === 'Aditya Birla Capital' && /\bupi\b/i.test(head) && AUTOMATIC.test(text) && knownMerchant(payee, true, 'Investments')) || known;
    if (SELF.test(text)) return 'Own account transfer';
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

  if (cardStatement && credit && /\bcash ?back\b/i.test(text)) return 'Cashback';
  if (cardStatement && credit && (CARD_BILL.test(text) || /\bpayment\b|\btransfer\b|\bpmt\b|thank you/i.test(text))) return CARD_PAYMENT;
  if (/(?<!@)\bupi\b/i.test(head) && !/^(?:pos|mmt|mps|imps|neft|rtgs)\b/i.test(text)) {
    // HDFC: UPI-NAME-handle-IFSC-ref-note   SBI, Axis: UPI/DR|P2M/ref/NAME/bank/...   ICICI: UPI/NAME/handle/... or UPI/ref/note/handle/...
    const after = text.slice(text.search(/(?<!@)\bupi\b/i) + 3);
    const parts = after.split(/^\s*\//.test(after) ? '/' : '-').slice(1).map((s) => s.trim());
    const handle = parts.find((s) => s.includes('@')) ?? '';
    const typed = parts.some((s, i) => i < 2 && /^(?:dr|cr|p2[amp])$/i.test(s));
    while (parts.length && /^(?:dr|cr|p2[amp]|rev\w*|auto ?pay\w*|(?:e-?)?mandate\w*|[\d ]+)$/i.test(parts[0])) parts.shift();
    // With a reference number first and no type, the next part is the sender's own note, which can name anyone.
    const noteFirst = !typed && /^[\s/-]*\d[\d\s]*[/-]/.test(after);
    const payee = parts[0] ?? '';
    // HDFC: everything after the reference. Others: whatever is not the payee, the handle or a number.
    seen.note = /^\s*\//.test(after) ? parts.slice(noteFirst ? 0 : 1).filter((s) => !/@|\d{4}/.test(s)).join(' ') : /.*-\s*\d[\d\s]{8,}(?:[-,]|$)(.*)/s.exec(after)?.[1] ?? '';
    const unclear = noteFirst || payee.includes('@') || (payee.match(/[-/]/g) ?? []).length > 1;
    return payeeName(unclear ? '' : payee, handle);
  } else if (!cardStatement && /\b(?:imps|neft|rtgs|tpt|ift|inft?|mmt|mps|ft|funds? ?(?:transfer|trf))\b/i.test(head)) {
    const parts = text.split(/[-/*:]/).map((s) => s.trim())
      .filter((s) => s && !/[\d@]/.test(s) && !/^(?:x+|(?:imps|neft|rtgs|tpt|ift|inft?|mmt|mps|ft|p2[amp]|cr|dr|ib|mb|to|by)(?: (?:cr|dr))?|ib funds transfer.*|funds? ?(?:transfer|trf).*)$/i.test(s));
    // HDFC and Axis print the note last, after the other account; ICICI, and HDFC's own "TPT", print it before the name.
    const cells = text.split(/[-/*:]/).map((s) => s.trim());
    const number = cells.findLastIndex((s) => /\d{3}/.test(s));
    seen.note = /^(?:mmt|mps)\b/i.test(head) ? parts[0] ?? '' : /\btpt\b/i.test(head) ? (parts.length > 1 ? parts[0] : '') : cells.slice(number + 1).filter((s) => s !== parts[0]).join(' ');
    // Transfers inside a bank have no fixed order: copy nothing.
    return payeeName(/^(?:mmt|mps)\b|\b(?:tpt|ift|inft?|ft|funds? ?(?:transfer|trf))\b/i.test(head) ? '' : parts[0] ?? '');
  }

  if (!cardStatement) {
    if (FEE.test(text) && !knownMerchant(text)) return 'Bank charges';
    if (/^(?:atw|nwd|eaw|atm|nfs)\b|\batm ?(?:wdl?|cash|withdrawal)|\bcash ?(?:wdl|withdrawal)/i.test(text)) return 'ATM withdrawal';
    if (/\bcash ?dep|^by cash\b|\bcdm\b/i.test(text)) return 'Cash deposit';
    if (CARD_BILL.test(text)) return CARD_PAYMENT;
  }
  const known = knownMerchant(text);
  if (known) return !credit && GATEWAYS.includes(known) && saysFund(text) ? 'Mutual fund' : known;
  if (cardStatement || /\b(?:pos|pcd|vps|vsi|vin|ips|ecom|dc si|debit card|sbipo?[sg])\b/i.test(head)) {
    if (FEE.test(text) || /\b(?:fees|markup|gst|igst|cgst)\b/i.test(text)) return 'Bank charges';
    return (!isHolder(text) && display(text)) || 'Card purchase';
  }
  if (credit && /\b(?:salary|payroll)\b/i.test(text)) return 'Salary';
  if (credit && /\bdiv(?:idend)?\b/i.test(text)) return 'Dividend';
  const byBank = /\b(?:n?ach|ecs|bil|billpay)\b/i.test(head) || AUTOMATIC.test(text);
  if (byBank) seen.payee = text.split(/[-/\s]+/).filter((s) => !/\d/.test(s) && !NOISE.test(s)).join('');
  const company = byBank && !isHolder(text) && display(text.split(/[-/]/).find((part) => isBusiness(part)) ?? '');
  if (company) return company;
  if (!credit && saysFund(text)) return 'Mutual fund';
  if (byBank) return credit ? 'Bank credit' : /\b(?:emi|loan)\b/i.test(text) ? 'Loan EMI' : 'Automatic payment';
  if (SELF.test(text)) return 'Own account transfer';
  if (credit && /\bprin(?:cipal)?\b|redeem/i.test(text)) return 'Fixed deposit'; // the money itself, not only its interest
  if (/\b(?:emi|loan)\b/i.test(text)) return 'Loan EMI';
  if (/\b(?:chq|cheque|cts|micr|clg)\b/i.test(text)) return 'Cheque';
  if (/\btds\b/i.test(text)) return 'Tax deducted';
  if (/\b(?:fd|rd|fixed deposit|recurring deposit|sweep)\b/i.test(text) && !/\bint(?:erest)?\b/i.test(text)) return 'Fixed deposit';
  if (/\bint(?:erest)?\b/i.test(text)) return credit ? 'Interest' : 'Bank charges';
  if (/\b(?:fees?|gst|amb|markup)\b/i.test(text)) return 'Bank charges';
  return credit ? 'Bank credit' : 'Bank payment';
}

/**
 * `merchant` is safe to keep. `payee` (a UPI ID or a name) and `note` are not: use them and let go.
 * @param narration printed lines separated by "\n"; banks break lines in the middle of words
 * @param holder account holder's name, used only to recognise transfers to themselves
 */
export function readNarration(narration: string, direction: ParsedTxn['direction'], { holder = '', cardStatement = false } = {}): Seen & { merchant: string } {
  // A PAN goes first, as a whole: dropping only its digits would leave its letters behind.
  const text = normal(narration)
    .replace(/[\w.+]*\n[\w.+]*(?=\s*@)/g, '') // an email or handle broken before its @
    .replace(/\b(?:[a-z][\s-]*){5}(?:\d[\s-]*){4}[a-z]\b/gi, (m) => (m.includes('-') ? '-' : ' '));
  // Both halves of a code broken over two lines are removed; "PRIVA" + "TE" becomes a word again.
  // ponytail: an unusual name broken inside a word keeps the gap ("Acme Widge Ts"); banks do not print a hyphen.
  const spaced = text.replace(/([^\s\-/:*|]*)\n([^\s\-/:*|]*)/g, (_, a, b) => (/@/.test(a + b) ? '@' : /\d/.test(a + b) ? ' ' : a && b && isBusiness(a + b) ? a + b : `${a} ${b}`));
  const joined = text.replace(/\n/g, '');
  const seen = [{ payee: '', note: '' }, { payee: '', note: '' }];
  const names = [spaced, joined].map((t, i) => identify(t, direction, holder, cardStatement, seen[i]));
  const name = names.find((n) => !GENERIC.includes(n) && n !== 'Mutual fund') ?? names.find((n) => !GENERIC.includes(n)) ?? names[0];
  return {
    merchant: hasSensitive(name) ? (direction === 'credit' ? 'Bank credit' : 'Bank payment') : name,
    // The same payee has to read the same wherever the line breaks.
    payee: (/[-/]([^-/@]+@[a-z]\w*)/i.exec(normal(narration).replace(/\s/g, ''))?.[1] ?? seen[1].payee.replace(/[^\p{L}]/gu, '')).toLowerCase(),
    note: [...new Set(seen.map((s) => s.note.trim()))].join(' '),
  };
}
export const merchantFrom = (...args: Parameters<typeof readNarration>) => readNarration(...args).merchant;
