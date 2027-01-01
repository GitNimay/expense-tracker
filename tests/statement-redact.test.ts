import assert from 'node:assert/strict';
import { test } from 'node:test';
import { categorize, GENERIC } from '../src/statement/categorize.ts';
import { classify, learnKey, mislabelled, others, reread, ruleKey } from '../src/statement/classify.ts';
import { hasSensitive, merchantFrom } from '../src/statement/redact.ts';

// All invented.
const SECRETS = {
  account: '50100000001234', accountSpaced: '5010 0000 0012 34', aadhaar: '200000001234', aadhaarSpaced: '2000 0000 1234', aadhaarDashed: '2000-0000-1234',
  pan: 'ABCDE1234F', panLower: 'abcde1234f', panSpaced: 'ABCDE 1234 F', card: '4000000000001234', cardSpaced: '4000 0000 0000 1234', cardDashed: '4000-0000-0000-1234',
  cardMasked: '400000XXXXXX1234', cardStars: '400000******1234', cardSpacedMask: '4000 00XX XXXX 1234', cardLast4: 'XXXX XXXX XXXX 1234', accountMasked: 'XXXXXXXX1234',
  ifsc: 'HDFC0001234', ifscLetters: 'SBIN0ABCDEF', phone: '9876543210', phoneCountry: '+91 98765 43210', phoneDashed: '+91-98765-43210', phoneZero: '098765 43210',
  email: 'ravi.testwala@example.com', emailSpaced: 'ravi.testwala @ example.com', handle: 'ravi.testwala@okaxis', handlePhone: '9876543210@ybl', handleUnderscore: 'ravi_testwala@upi',
  rrn: '412345678901', utr: 'CITIN24412345678', customer: 'CUST0012345', customerShort: 'CID12345', fullWidth: '９８７６５４３２１０', devanagari: '९८७६५४३२१०', zeroWidth: '98765\u200b43210',
};
const PEOPLE = ['RAVI TESTWALA', 'MEENA SAMPLE', 'MR ASHOK IMAGINARY', 'SMT LATA INVENTED', 'R K PRETEND', 'ANITA MORE', 'OLA PRETEND'];

test('hasSensitive finds every kind of identifier, alone and inside text', () => {
  for (const [kind, secret] of Object.entries(SECRETS)) {
    for (const text of [secret, `Paid ${secret} today`, `x-${secret}-y`]) assert.ok(hasSensitive(text), `${kind}: ${text}`);
  }
  for (const fine of ['Swiggy', 'Tata 1mg', '5paisa', 'ZEE5', '7 Eleven', "Domino's", 'Transfer to person', 'Studio 21', "BYJU'S", 'cult.fit', 'Max Life'])
    assert.ok(!hasSensitive(fine), fine);
});

const TEMPLATES = [
  'UPI-{p}-{s}-{s}-{s}-{s}', 'UPI-{p} {s}-x@ybl-SBIN0001234-412345678901-{s}', 'UPI-SHREE TEST STORES {s}-{s}-{s}-dinner {s} {p}', 'UPI-{s}-{p}-hotel', 'UPI-{s}',
  'UPI/{p}/{s}/{s}/Test Bank/{s}', 'UPI/412345678901/Medical for {p} {s}/{s}/Test Bank', 'UPI/DR/412345678901/{p}/SBIN/{s}/hotel {p}', 'TO TRANSFER-UPI/DR/{s}/{p}/SBIN/{s}/rent',
  'UPI/P2A/412345678901/{p}/{s}/restaurant', 'REV-UPI-{p}-{s}-{s}-food', 'IMPS-{s}-{p}-HDFC-{s}-medical {p}', 'IMPS-{s}-SHREE TEST STORES {s}-HDFC-{s}-for {p}',
  'MMT/IMPS/{s}/hotel for {p}/{p}/{s}', 'IMPS/P2A/{s}/{p}/{s}/school', 'NEFT DR-{s}-{p}-NETBANK, MUM-{s}-school fees {p}', 'NEFT CR-{s}-TEST TRADERS PVT LTD {s}-{p}-{s}',
  'NEFT*{s}*{s}*{p}--', 'RTGS CR-{s}-{p}-{s}', '{s}-TPT-hospital {p}-{p}', 'IB FUNDS TRANSFER DR-{s}-{p} STORES', 'FT - {s} - {p}', 'POS {s} TEST STORES {s}', 'ME DC SI {s} TEST STORES {s}',
  'ACH D- TEST FINANCE LTD-{s}', 'ACH C- {s} {p}', 'CHQ PAID-MICR CTS-{s}-{p}', 'CASH DEPOSIT BY {p} {s}', 'ATW-{s}-{s}-MUMBAI', 'CC {s} AUTOPAY SI-TAD', 'IB BILLPAY DR-HDFCPE-{s}',
  'SOMETHING NEW {s} {p} HOSPITAL', '{s}', '{p}', '{p} {s} STORES', 'EMI {s} {p}', 'BIL/ONL/{s}/{p}/{s}', 'INF/INFT/{s}/{p}/hotel', 'TEST STORES',
];

test('nothing sensitive survives, whatever the format and wherever the line is broken', () => {
  const outputs = new Set<string>();
  for (const template of TEMPLATES) {
    for (const secret of Object.values(SECRETS)) {
      for (const person of PEOPLE) {
        const whole = template.replaceAll('{s}', secret).replaceAll('{p}', person);
        // Every possible line break for one person, a few for the others.
        const step = person === PEOPLE[0] ? 1 : 9;
        for (let cut = 0; cut < whole.length; cut += step) {
          const narration = cut ? `${whole.slice(0, cut)}\n${whole.slice(cut)}` : whole;
          for (const direction of ['debit', 'credit'] as const) {
            const merchant = merchantFrom(narration, direction);
            if (outputs.has(merchant)) continue;
            outputs.add(merchant);
            const where = `${JSON.stringify(narration)} -> ${merchant}`;
            assert.ok(!hasSensitive(merchant), where);
            assert.ok(!/\d/.test(merchant), where);
            assert.ok(!/ravi|testwala|meena|sample|ashok|imaginary|lata|invented|pretend|anita|okaxis|example|cust|abcde|citin/i.test(merchant), where);
          }
        }
      }
    }
  }
  assert.ok(outputs.has('Transfer to person') && outputs.has('Test Stores') && outputs.has('Shree Test Stores'));
});

test('unknown payees are people; the note never names the payee', () => {
  const person = (n: string) => assert.equal(merchantFrom(n, 'debit'), 'Transfer to person', n);
  person('UPI-RAVI TESTWALA-ravi@okaxis-HDFC0001234-412345678901-SWIGGY SPLIT');
  person('UPI-BLUE HORIZON-blue@okaxis-YESB0000001-412345678901-UPI');
  // A shop's QR code, which may be in its owner's name: not a person, and the name is not copied.
  assert.equal(merchantFrom('UPI-BLUE HORIZON-Q12345678@YBL-YESB0000001-412345678901-UPI', 'debit'), 'Shop payment');
  person('UPI/412345678901/Hotel Test Palace/ravi@okaxis/Test Bank');
  person('UPI/41\n2345678901/Hotel Test Palace/ravi@okaxis/Test Bank');
  person('UPI- /RAVI TESTWALA/412345678901/hotel bill/Test Bank');
  person('IMPS-412345678901-RAVI TESTWALA-HDFC-XXXXXXXX1234-MEDICAL STORES');
  person('50100000001234-TPT-TEST HOSPITAL-RAVI TESTWALA');
  person('UPI-MR ASHOK STORES-x@ybl-SBIN0001234-412345678901-UPI');
  assert.equal(merchantFrom('UPI-RAVI TESTWALA-ravi@okaxis-HDFC0001234-412345678901-UPI', 'credit'), 'Transfer from person');
});

test('a business word elsewhere in a bank payment does not expose a name', () => {
  for (const n of ['BIL/ONL/000000000001/RAVI TESTWALA/RENT', 'ACH D- TEST FINANCE LTD-RAVI TESTWALA'])
    assert.doesNotMatch(merchantFrom(n, 'debit'), /ravi|testwala/i, n);
});

test('names of merchants and labels', () => {
  const cases: [string, string, string, ('debit' | 'credit')?][] = [
    ['UPI-SWIGGY-swiggy@icici-ICIC0000123-412345678901-UPI', 'Swiggy', 'Food'],
    ['UPI-SWIG\nGY-swiggy@icici-ICIC0000123-412345678901-UPI', 'Swiggy', 'Food'],
    ['UPI-SWIGGY INSTAMART-x@icici-ICIC0000123-412345678901-UPI', 'Swiggy Instamart', 'Groceries'],
    ['POS 400000XXXXXX1234 DECATHLON SPORTS POS DEBIT', 'Decathlon', 'Shopping'],
    ['CRV POS 400000******1234 MYNTRA DESIGNS', 'Myntra', 'Shopping', 'credit'],
    ['ME DC SI 400000XXXXXX1234 NETFLIX', 'Netflix', 'Subscriptions'],
    ['UPI-LIFE INSURANCE CORP OF INDIA-lic@sbi-SBIN0001234-412345678901-UPI', 'LIC', 'Insurance'],
    ['ACH D- TP ACH ZERODHA-12345678', 'Zerodha', 'Investments'],
    ['ACH C- TEST WIDGETS LTD DIVIDEND-12345', 'Dividend', 'Income', 'credit'],
    ['ACH D- TEST FINANCE LTD-RAVI TESTWALA', 'Test Finance', 'Loans'],
    ['NWD-400000XXXXXX1234-TEST0001-PUNE', 'ATM withdrawal', 'Cash'],
    ['CC 000400000XXXXXX1234 AUTOPAY SI-TAD', 'Credit card payment', 'Card bills'],
    ['UPI-CRED CLUB-cred.club@axisb-UTIB0001234-412345678901-PAYMENT ON CRED', 'CRED', 'Card bills'],
    ['IMPS-412345678901-SELF-ICIC-XXXXXXXX1234-SELF TRANSFER', 'Own account transfer', 'Transfers'],
    ['CREDIT INTEREST CAPITALISED', 'Interest', 'Income', 'credit'],
    ['EMI 123456789 CHQ S12345 042412345', 'Loan EMI', 'Loans'],
    ['SMS CHARGES APR-JUN 24 INCL GST', 'Bank charges', 'Charges'],
    ['UPI-RAVI TESTWALA-ravi@okaxis-HDFC0001234-412345678901-RENT APRIL', 'Transfer to person', 'Rent'],
    ['UPI-TEST FRESH VEGETABLES-Q1@YBL-YESB0000001-412345678901-UPI', 'Test Fresh Vegetables', 'Groceries'],
  ];
  for (const [narration, merchant, category, direction = 'debit'] of cases) {
    assert.deepEqual(named(narration, direction), [merchant, category], narration);
  }
  assert.equal(merchantFrom('NEFT DR-SBIN0001234-ASHA K EXAMPLE-NETBANK-1', 'debit', { holder: 'ASHA EXAMPLE' }), 'Own account transfer');
  assert.equal(merchantFrom('NEFT DR-SBIN0001234-RAVI EXAMPLE-NETBANK-1', 'debit', { holder: 'ASHA EXAMPLE' }), 'Transfer to person');
});

test('credits that are not refunds never cancel spending', () => {
  const cat = (n: string, d: 'debit' | 'credit' = 'credit') => classify(n, d, { Amazon: 'Shopping' }).category;
  assert.equal(cat('CASH DEPOSIT BY TEST BRANCH'), 'Transfers');
  assert.equal(cat('NEFT CR-HDFC0001234-AMAZON DEVELOPMENT CENTRE INDIA PVT LTD-ASHA-SALARY APR'), 'Income');
  assert.equal(cat('NEFT CR-HDFC0001234-BAJAJ FINANCE LTD-ASHA EXAMPLE-412345'), 'Transfers');
  assert.equal(cat('ACH C- LIC OF INDIA-412345'), 'Transfers');
  assert.equal(cat('PRIN AND INT AUTO_REDEEM 50300000000123'), 'Investments');
  assert.equal(cat('IB BILLPAY DR-HDFC7G-400000XXXXXX1234', 'debit'), 'Card bills');
  // A failed payment that came back does cancel, as does a shop's refund.
  assert.equal(cat('REV-UPI-RAVI TESTWALA-ravi@okaxis-HDFC0001234-412345678901-UPI'), 'People');
  assert.equal(cat('UPI-BLUE HORIZON-Q12345678@YBL-YESB0000001-412345678901-REFUND'), 'Other');
  // Money from a person, a cashback and a tax refund are not refunds of anything bought.
  assert.equal(cat('UPI-RAVI TESTWALA-ravi@okaxis-HDFC0001234-412345678901-DINNER SHARE'), 'Transfers');
  assert.equal(cat('UPI-TEST REWARDS-x@okaxis-UTIB0001234-412345678901-CASHBACK'), 'Income');
  assert.equal(cat('NEFT CR-SBIN0001234-INCOME TAX DEPT-REFUND-412345'), 'Income');
  assert.equal(cat('UPI-AMAZON-amazon@apl-UTIB0001234-412345678901-REFUND'), 'Shopping');
});

test('people who share a name with a brand', () => {
  const name = (payee: string, handle = 'x1@ybl') => merchantFrom(`UPI-${payee}-${handle}-YESB0000001-412345678901-UPI`, 'debit');
  for (const p of ['ZARA KHAN', 'TANISHQ SHARMA', 'KUVERA SINGH', 'FORTIS KUMAR']) assert.equal(name(p), 'Transfer to person', p);
  assert.equal(name('RAVI KUMAR', 'ola.ravi@ybl'), 'Transfer to person');
  assert.deepEqual([name('ZARA'), name('OLA CABS'), name('FORTIS HOSPITAL'), name('ANYTHING', 'ola@ybl')], ['Zara', 'Ola', 'Fortis', 'Ola']);
  assert.deepEqual([name('PAYTM FASTAG'), name('TORRENT POWER'), name('SHELL')], ['FASTag', 'Torrent Power', 'Shell']);
});

test('category traps: words inside other words', () => {
  const pos = (s: string, direction: 'debit' | 'credit' = 'debit') => {
    const narration = `POS 400000XXXXXX1234 ${s}`;
    return categorize(merchantFrom(narration, direction), narration, direction, {});
  };
  assert.equal(pos('MOTOROLA'), 'Shopping'); // ola
  assert.equal(pos('PREMIUM FASHIONS'), 'Shopping'); // emi
  assert.equal(pos('PUBLIC LIBRARY'), 'Other'); // lic
  assert.equal(pos('TEST BARBER'), 'Personal care'); // bar
  assert.equal(pos('UBEROI TEST'), 'Other'); // uber
  assert.equal(pos('STEAMED MOMOS'), 'Food'); // steam
  assert.equal(pos('CURRENT AFFAIRS'), 'Other'); // rent
  assert.equal(pos('INCREDIBLE THINGS'), 'Other'); // cred
  assert.equal(pos('BIGBASKET'), 'Groceries');
  assert.equal(pos('OLA CABS'), 'Travel');
  assert.equal(pos('OLA CABS', 'credit'), 'Travel'); // refund
});

test('learned rules win, but never for names shared by unrelated payments', () => {
  assert.equal(categorize('Swiggy', '', 'debit', { Swiggy: 'Groceries' }), 'Groceries');
  assert.equal(categorize('constructor', '', 'debit', {}), 'Other');
  for (const name of GENERIC) assert.equal(categorize(name, '', 'debit', { [name]: 'Rent' }), / person$/.test(name) ? 'People' : 'Other', name);
});

const named = (narration: string, direction: 'debit' | 'credit' = 'debit') => {
  const { merchant, category } = classify(narration, direction, {});
  return [merchant, category];
};
const upi = (payee: string, note = 'UPI', handle = 'x1@ybl') => `UPI-${payee}-${handle}-YESB0000001-412345678901-${note}`;

test('investments, in the shapes HDFC prints', () => {
  for (const [narration, merchant] of [
    ['ACH D- INDIAN CLEARING CORP-0000000000AB', 'Indian Clearing Corp'], ['ACH D- NSE CLEARING LIMITED-123456', 'Indian Clearing Corp'],
    ['ACH D- TP ACH ICCL-123456', 'Indian Clearing Corp'], ['ACH D- BSE LIMITED-123456', 'Mutual fund'], ['ACH D- MF UTILITIES INDIA-123456', 'Mutual fund'],
    ['ACH D- CMPF-123456', 'Mutual fund'], ['ACH D- NSEMF-123456', 'Mutual fund'], ['ACH D- CAMSPAY-123456', 'CAMS'], ['ACH D- KFIN TECHNOLOGIES-123456', 'KFintech'],
    ['ACH D- TP ACH ABSLAMC-123456', 'Aditya Birla Sun Life'], ['ACH D- ADITYA BIRLA SUN LI\nFE MUTUAL FUND-123456', 'Aditya Birla Sun Life'],
    ['ACH D- BSL MF-123456', 'Aditya Birla Sun Life'], ['ACH D- BIRLA SUN LIFE-123456', 'Aditya Birla Sun Life'], [upi('ADITYA BIRLA SUN LIFE AMC LTD'), 'Aditya Birla Sun Life'],
    ['ACH D- SBIMF-123456', 'SBI Mutual Fund'], ['ACH D- HDFC MUTUAL FUND-123456', 'HDFC Mutual Fund'], ['IB BILLPAY DR-HDFCMF-123456', 'HDFC Mutual Fund'],
    ['ACH D- ICICI PRUDENTIAL MUTU-123456', 'ICICI Prudential Mutual Fund'], ['ACH D- NIPPON LIFE INDIA ASSET MANAGEMENT-1', 'Nippon India Mutual Fund'],
    ['ACH D- KOTAK MAHINDRA MF-123456', 'Kotak Mutual Fund'], ['ACH D- PPFAS MUTUAL FUND-123456', 'Parag Parikh Mutual Fund'], ['ACH D- LIC MF-123456', 'LIC Mutual Fund'],
    [upi('ZERODHA BROKING LTD', 'MANDATEEXECUTE', 'ZERODHA@HDFCBANK'), 'Zerodha'], ['NEFT DR-HDFC0000001-ZERODHA BROKING LTD-NETBANK, MUM-HDFCN520-ZERODHA', 'Zerodha'],
    [upi('ETMONEY', 'SIP'), 'ET Money'], [upi('TEST VENTURES LTD', 'ETMONEY'), 'ET Money'], [upi('RAZORPAY', 'GROWW SIP'), 'Groww'],
    [upi('RAZORPAY', 'SIP'), 'Mutual fund'], [upi('BILLDESK MF'), 'Mutual fund'], ['ACH D- BILLDESK-SIP 123456', 'Mutual fund'],
    [upi('NEXTBILLION TECHNOLOGY PRIVATE LIMITED'), 'Groww'], [upi('RAISE SECURITIES PRIVATE LIMITED'), 'Dhan'], [upi('DHAN'), 'Dhan'], [upi('JAR'), 'Jar'],
    [upi('FYERS SECURITIES'), 'Fyers'], [upi('PAYTM MONEY'), 'Paytm Money'], [upi('SAFEGOLD'), 'Digital gold'], [upi('JUPITER GOLD'), 'Digital gold'],
    // Unknown names, where the words say it.
    [upi('BLUE HORIZON', 'SIP MANDATEEXECUTE'), 'Mutual fund'], ['ACH D- BLUE HORIZON SIP-123456', 'Mutual fund'], ['EMANDATE BLUE HORIZON MF 123456', 'Mutual fund'],
    ['ACH D- TEST HOUSE LTD-SIP-123456', 'Test House'], [upi('TEST VENTURES LLP', 'UPI', 'test.brk@validhdfc'), 'Test Ventures'],
  ]) assert.deepEqual(named(narration), [merchant, 'Investments'], narration);
  assert.deepEqual(named('NEFT CR-HDFC0000001-ZERODHA BROKING LTD-ASHA EXAMPLE-412345', 'credit'), ['Zerodha', 'Investments']);
});

test('the same groups sell insurance, loans and shirts', () => {
  for (const [narration, category] of [
    ['ACH D- ADITYA BIRLA SUN LIFE INSURANCE-123456', 'Insurance'], ['ACH D- ABSLI-123456', 'Insurance'], ['ACH D- ADITYA BIRLA HEALTH INSU-123456', 'Insurance'],
    ['ACH D- ADITYA BIRLA SUN LIFE IN\nSURANCE-123456', 'Insurance'], ['ACH D- ADITYA BIRLA CAPITAL LTD-123456', 'Loans'], ['ACH D- ADITYA BIRLA FINANCE LTD-123456', 'Loans'], ['ACH D- ADITYA BIRLA HOUSING FIN-123456', 'Loans'],
    [upi('ADITYA BIRLA FASHION AND RETAIL LTD'), 'Shopping'], ['ACH D- ADITYA BIRLA CAPITAL-SIP 123456', 'Investments'],
    ['ACH D- SBI LIFE-123456', 'Insurance'], ['ACH D- HDFC LIFE-SIP-123456', 'Insurance'], ['ACH D- ICICI PRUDENTIAL LIFE-123456', 'Insurance'], ['ACH D- LIC OF INDIA-123456', 'Insurance'],
    ['ACH D- HDFC BANK LTD-123456', 'Other'], ['ACH D- KOTAK MAHINDRA BANK-123456', 'Other'], ['ACH D- IDFC FIRST BANK-123456', 'Other'],
    ['ACH D- MOTILAL OSWAL HOME FINANCE-123456', 'Loans'], ['ACH D- BAJAJ FINANCE LTD-123456', 'Loans'], ['ACH D- TEST MF LOAN EMI-123456', 'Loans'],
    ['ACH D- SIP RETURN CHARGES-123456', 'Charges'], ['POS 400000XXXXXX1234 CAMSCANNER', 'Other'], ['POS 400000XXXXXX1234 SIP N BITE CAFE', 'Food'],
  ]) assert.equal(named(narration)[1], category, narration);
});

test('nothing is an investment unless the words say so', () => {
  for (const n of [
    upi('RAVI TESTWALA', 'SIP', 'ravi@okaxis'), upi('RAVI TESTWALA', 'ZERODHA', 'ravi@okaxis'), upi('RAVI TESTWALA', 'MUTUAL FUND', 'ravi@okaxis'), upi('RAVI TESTWALA', 'MANDATEEXECUTE', 'ravi@okaxis'),
    upi('DHAN SINGH'), upi('PARAG PARIKH'), upi('SUNDARAM K'), upi('BIRLA TESTWALA'), upi('NAVI SINGH'),
  ]) assert.deepEqual(named(n), ['Transfer to person', 'People'], n);
  assert.deepEqual(named('ACH D- BLUE HORIZON-123456'), ['Automatic payment', 'Other']);
});

test('AutoPay collects investments and subscriptions; only what names a card is a card bill', () => {
  for (const [narration, merchant, category] of [
    ['UPI-AUTOPAY-ZERODHA BROKING LTD-zerodha@hdfcbank-HDFC0000001-412345678901', 'Zerodha', 'Investments'],
    ['ACH D- INDIAN CLEARING CORP AUTOPAY-123456', 'Indian Clearing Corp', 'Investments'], ['SI ETMONEY AUTOPAY 123456', 'ET Money', 'Investments'],
    [upi('ADITYA BIRLA SUN LIFE AUTOPAY'), 'Aditya Birla Sun Life', 'Investments'], [upi('ADITYA BIRLA CAPITAL LTD', 'AUTOPAY'), 'Aditya Birla Sun Life', 'Investments'],
    [upi('NETFLIX AUTOPAY'), 'Netflix', 'Subscriptions'], ['ZERODHA AUTOPAY', 'Zerodha', 'Investments'], ['BLUE HORIZON AUTOPAY', 'Automatic payment', 'Other'],
    ['IB BILLPAY DR-HDFCXX-123456', 'Automatic payment', 'Other'], ['NEFT DR-HDFC0000001-ZERODHA BROKING LTD-NETBANK-1-SELF', 'Zerodha', 'Investments'],
    ['IB BILLPAY DR-HDFC7G-400000XXXXXX1234', 'Credit card payment', 'Card bills'], ['IB BILLPAY DR-SBICC-400000XXXXXX1234', 'Credit card payment', 'Card bills'],
    ['CC 000400000XXXXXX1234 AUTOPAY SI-MAD', 'Credit card payment', 'Card bills'], [upi('TEST BANK CREDIT CARD'), 'Credit card payment', 'Card bills'],
    [upi('SBI CARDS AND PAYMENT SERVICES'), 'Credit card payment', 'Card bills'], ['CREDIT CARD ANNUAL FEE', 'Bank charges', 'Charges'],
  ]) assert.deepEqual(named(narration), [merchant, category], narration);
  const card = classify('AUTOPAY THANK YOU', 'credit', { 'Credit card payment': 'Investments' }, { cardStatement: true });
  assert.deepEqual([card.merchant, card.category], ['Credit card payment', 'Card bills']); // the rule is about what leaves the bank
});

test('the payer\'s own note decides for a person or an unknown shop, in every bank\'s layout', () => {
  const ravi = (note: string) => named(upi('RAVI TESTWALA', note, 'ravi@okaxis'))[1];
  for (const [note, category] of [
    ['RENT APRIL', 'Rent'], ['DINNER', 'Food'], ['DIN\nNER', 'Food'], ['PETROL', 'Fuel'], ['AUTO', 'Travel'], ['MILK', 'Groceries'], ['MAID', 'Home'], ['HAIR CUT', 'Personal care'],
    ['SCHOOL FEES', 'Education'], ['BIRTHDAY GIFT', 'Gifts'], ['LIGHT BILL', 'Bills'], ['MEDICINES', 'Healthcare'], ['MOVIE TICKETS', 'Entertainment'], ['CAR EMI', 'Loans'],
    // Written by apps, or saying nothing.
    ['UPI', 'People'], ['PAYMENT FROM PHONE', 'People'], ['PAID VIA CRED', 'People'], ['SENT USING PAYTM', 'People'], ['AUTO PAY', 'People'], ['FOR RAVI', 'People'], ['', 'People'],
  ]) assert.equal(ravi(note), category, note);
  for (const narration of [
    'UPI/DR/412345678901/RAVI TESTWALA/SBIN/ravi@okaxis/dinner', 'UPI/P2A/412345678901/RAVI TESTWALA/SBIN/dinner', 'UPI/412345678901/dinner/ravi@okaxis/Test Bank', 'UPI/RAVI TESTWALA/ravi@okaxis/dinner/Test Bank/412345678901',
    'IMPS-412345678901-RAVI TESTWALA-HDFC-XXXXXXXX1234-DINNER', 'NEFT DR-SBIN0001234-RAVI TESTWALA-NETBANK, MUM-HDFCN520-DINNER', '50100000001234-TPT-DINNER-RAVI TESTWALA', 'MMT/IMPS/412345678901/dinner/RAVI TESTWALA/HDFC0001234',
  ]) assert.deepEqual(named(narration), ['Transfer to person', 'Food'], narration);
  assert.deepEqual(named(upi('BLUE HORIZON', 'PETROL', 'paytmqr0000@paytm')), ['Shop payment', 'Fuel']);
  assert.deepEqual(named(upi('TEST GENERAL STORES', 'BREAKFAST')), ['Test General Stores', 'Food']); // stronger than a word in the name
  assert.deepEqual(named(upi('SWIGGY', 'PETROL')), ['Swiggy', 'Food']); // weaker than a known merchant
});

test('a shop is told from a person by its UPI ID, and not guessed at', () => {
  for (const handle of ['paytmqr281@paytm', 'PAYTM-123456@PTYBL', 'BHARATPE.90000@FBPE', 'Q12345678@YBL', 'GPAY-00000000000@OKBIZAXIS', 'vyapar.17@hdfcbank', 'blue.rzp@axisbank'])
    assert.equal(named(upi('BLUE HORIZON', 'UPI', handle))[0], 'Shop payment', handle);
  for (const handle of ['9000000001@ybl', 'blue@okaxis', 'blue.q@ibl', 'blue@ptyes']) assert.deepEqual(named(upi('BLUE HORIZON', 'UPI', handle)), ['Transfer to person', 'People'], handle);
  assert.deepEqual(named('UPI/P2M/412345678901/BLUE HORIZON/Test Bank/UPI'), ['Shop payment', 'Other']);
});

test('kinds of payment that used to be Other or Bills', () => {
  for (const [narration, category] of [
    ['POS 400000XXXXXX1234 TEST UNISEX SALON', 'Personal care'], ['POS 400000XXXXXX1234 TEST FURNITURE', 'Home'], ['POS 400000XXXXXX1234 TEST TYRES', 'Travel'],
    [upi('SRI TEST TEMPLE'), 'Gifts'], [upi('URBAN COMPANY'), 'Home'], [upi('BESCOM'), 'Bills'], ['INT TDS DEDUCTED', 'Taxes'], ['INCOME TAX PAYMENT 123456', 'Taxes'],
    ['ACH D- TATA CAPITAL LTD-123456', 'Loans'], [upi('OPENAI CHATGPT'), 'Subscriptions'], [upi('NAMMA YATRI'), 'Travel'], ['CHQ PAID-MICR CTS-MG RD', 'Other'],
  ]) assert.equal(named(narration)[1], category, narration);
  for (const person of ['AMUL SHARMA', 'TIRUMALA RAO', 'NANDINI K', 'SAFAL SINGH', 'PORTER SAMPLE', 'ALLEN SAMPLE']) assert.equal(named(upi(person))[0], 'Transfer to person', person);
});

test('a correction is remembered for a payee without keeping who it is', () => {
  const salt = 'salt-1';
  const read = (narration: string, rules = {}, direction: 'debit' | 'credit' = 'debit', s = salt) => classify(narration, direction, rules, { salt: s });
  const first = read(upi('RAVI TESTWALA', 'UPI', 'ravi.testwala@okaxis'));
  assert.match(first.payee!, /^#[0-9a-z]{1,11}$/);
  const key = ruleKey(first.merchant, first.payee)!;
  const again = read(`UPI-RAVI TEST\nWALA-RAVI.TEST\nWALA@OKAXIS-SBIN0001234-499999999999-PAYMENT FROM PHONE`, { [key]: 'Rent' });
  assert.deepEqual(again, { merchant: 'Transfer to person', category: 'Rent', payee: first.payee }); // other reference, line breaks and capitals
  assert.equal(read(upi('RAVI TESTWALA', 'UPI', 'another@okaxis'), { [key]: 'Rent' }).category, 'People');
  assert.equal(read(upi('RAVI TESTWALA', 'UPI', 'ravi.testwala@okaxis'), { [key]: 'Rent' }, 'credit').category, 'Transfers'); // money back is not rent
  assert.notEqual(read(upi('RAVI TESTWALA', 'UPI', 'ravi.testwala@okaxis'), {}, 'debit', 'salt-2').payee, first.payee);
  assert.equal(read('IMPS-412345678901-RAVI TESTWALA-HDFC-XXXXXXXX1234-A').payee, read('IMPS-499999999999-RAVI TEST\nWALA-HDFC-XXXXXXXX1234-B').payee);
  assert.equal(read('ACH D- BLUE HORIZON-000123').payee, read('ACH D- BLUE HORIZON-000456').payee);
  assert.equal(read(upi('SWIGGY')).payee, undefined); // it has a name
  assert.equal(ruleKey('Swiggy', undefined), 'Swiggy');
  assert.equal(learnKey('debit', 'Credit card payment'), 'Credit card payment');
  assert.equal(learnKey('credit', 'Credit card payment'), undefined, 'arriving on the card, it says nothing about the bank account');
  assert.equal(read('CHQ PAID-MICR CTS-123456').payee, undefined);
  assert.equal(classify(upi('RAVI TESTWALA'), 'debit', {}).payee, undefined); // no salt, no key
});

test('reading a statement again improves what the app decided, never what the user did', () => {
  const now = (merchant: string, category: string, over = {}) => ({ date: '2026-01-01', amountPaise: 1, direction: 'debit', seq: 0, merchant, category, ...over }) as Parameters<typeof reread>[0];
  for (const [better, stored, was, chosen, expected] of [
    [now('Transfer to person', 'People'), 'Other', 'Transfer to person', false, 'People'],
    [now('Transfer to person', 'People'), 'Other', 'Transfer to person', true, 'Other'],
    [now('Netflix', 'Subscriptions'), 'Transfers', 'Credit card payment', false, 'Subscriptions'],
    [now('Netflix', 'Subscriptions'), 'Transfers', 'Transfer to person', false, 'Transfers'], // never automatic for a person: the user's
    [now('Netflix', 'Subscriptions'), 'Entertainment', 'Netflix', false, 'Subscriptions'],
    [now('Transfer to person', 'Loans'), 'Bills', 'Transfer to person', false, 'Bills'],
    [now('Zerodha', 'Investments'), 'Food', 'Zerodha', false, 'Food'],
    [now('Netflix', 'Subscriptions'), 'Investments', 'Credit card payment', false, 'Investments'], // moved on the owner's word
    [now('Shop payment', 'Other'), 'People', 'Transfer to person', false, 'People'],
    [now('Transfer to person', 'Food', { chosen: true }), 'Rent', 'Transfer to person', true, 'Food'],
  ] as const) assert.equal(reread(better, stored, was, chosen), expected, `${better.merchant} ${stored} ${was}`);
});

test('old "Credit card payment" debits become investments once, unless the user said otherwise', () => {
  const t = (id: string, category: string, direction = 'debit') => ({ id, category, direction }) as { id: string; category: 'Transfers'; direction: string };
  const txns = [t('sip', 'Transfers'), t('changed', 'Food'), t('card', 'Transfers', 'credit'), t('own', 'Transfers'), t('unnamed', 'Transfers')];
  const merchants = { sip: 'Credit card payment', changed: 'Credit card payment', card: 'Credit card payment', own: 'Own account transfer' };
  const ids = (rules = {}) => mislabelled(txns, merchants, rules).map((x) => x.id);
  assert.deepEqual(ids(), ['sip']);
  assert.deepEqual(ids({ 'Credit card payment': 'Investments' }), ['sip']); // the last try got as far as the rule
  assert.deepEqual(ids({ 'Credit card payment': 'Bills' }), []);
});

test('a change can reach every payment to the same merchant or payee', () => {
  const t = (id: string, category: string, direction = 'debit') => ({ id, category, direction }) as { id: string; category: 'Food'; direction: string };
  const txns = [t('a', 'Shopping'), t('b', 'Other'), t('refund', 'Shopping', 'credit'), t('salary', 'Income', 'credit'), t('mine', 'Gifts'), t('p1', 'People'), t('p2', 'People'), t('p3', 'People'), t('x', 'People')];
  const phone = {
    merchants: { a: 'Amazon', b: 'Amazon', refund: 'Amazon', salary: 'Amazon', mine: 'Amazon', p1: 'Transfer to person', p2: 'Transfer to person', p3: 'Transfer to person', x: 'Transfer to person' },
    payees: { p1: '#1', p2: '#1', p3: '#2' }, chosen: { mine: true as const },
  };
  const ids = (id: string, category: 'Home' | 'Other') => others(txns.find((x) => x.id === id)!, category, txns, phone).map((x) => x.id);
  assert.deepEqual(ids('a', 'Home'), ['b', 'refund']);
  assert.deepEqual(ids('a', 'Other'), ['refund']);
  assert.deepEqual([ids('p1', 'Home'), ids('p3', 'Home'), ids('x', 'Home')], [['p2'], [], []]);
});
