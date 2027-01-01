// Merchant names and keywords -> category. Everything is matched on whole words.
import type { Category } from '../contract.ts';
import type { MerchantRules, ParsedTxn } from './types.ts';

const word = (pattern: string) => new RegExp(`\\b(?:${pattern})\\b`, 'i');

/** Fund houses share their name with a bank, an insurer or a person, so a word for the fund itself has to follow. */
const fund = (name: string, brand: string): [string, string] =>
  [`${name} Mutual Fund`, `(?:${brand}) ?(?:mutu\\w*|mf\\w*|amc(?! ?ch)\\w*|asset?(?: ?m\\w*)?|funds? ?man\\w*)`];

// First match wins, so specific names come before general ones ("tata power" before "tata ...").
const TABLE: Partial<Record<Category, [name: string, pattern: string][]>>[] = [
  {
    // One group, many businesses: whatever is not one of these is its fund house, below.
    Insurance: [['Aditya Birla Insurance', '(?:birla|ab) ?sun ?life ?i(?:n\\w*)?|absl ?(?:life ?)?ins\\w*|a?bsli\\w*|aditya ?birla ?(?:capital ?)?(?:health|ins)\\w*|abhicl']],
    Bills: [['Aditya Birla Capital', 'aditya ?birla ?(?:fin|housing|home)\\w*|aditya ?birla ?capital(?!.*\\b(?:sip|mf|mutual|amc|sun ?life))|abh?fl']],
    Shopping: [['Aditya Birla Fashion', 'aditya ?birla ?(?:fashion|retail|lifestyle)\\w*|abfrl']],
  },
  {
    Groceries: [['Swiggy Instamart', 'swiggy ?instamart\\w*|instamart'], ['JioMart', 'jio ?mart']],
    Entertainment: [['Prime Video', 'amazon ?prime\\w*|prime ?video'], ['YouTube', '(?:google ?)?youtube\\w*'], ['Google Play', 'google ?play\\w*']],
    Transfers: [['CRED', 'cred(?: club)?|dreamplug\\w*'], ['Credit card payment', 'sbi ?cards?(?: and payment.*)?|credit ?cards?']],
    Investments: [
      ['HDFC Securities', 'hdfc ?sec(?:urities)?'], ['ICICI Direct', 'icici ?(?:direct|sec(?:urities)?)'], ['Kotak Securities', 'kotak ?sec(?:urities)?'],
      // Apps and brokers.
      ['Zerodha', 'zerodha\\w*'], ['Groww', 'groww\\w*|nextbillion\\w*'], ['Upstox', 'upstox\\w*|rksv\\w*'], ['Angel One', 'angel ?(?:one|broking)'], ['Kuvera', 'kuvera'],
      ['INDmoney', 'ind ?(?:money|stocks|wealth)|finzoom'], ['smallcase', 'smallcase'], ['ET Money', 'et ?money\\w*|moneygoals\\w*'], ['Paytm Money', 'paytm ?money'], ['5paisa', '5 ?paisa'],
      ['Dhan', '^dhan$|dhan ?(?:hq|brk|stocks?)|raise ?securities|moneylicious\\w*'], ['Fyers', 'fyers\\w*'], ['Sharekhan', 'sharekhan\\w*'], ['Shoonya', 'shoonya|finvasia\\w*'],
      ['Scripbox', 'scripbox\\w*'], ['FundsIndia', 'funds ?india'], ['Axis Direct', 'axis ?(?:direct|sec(?:urities)?)'], ['Wint Wealth', 'wint ?wealth'], ['Stable Money', 'stable ?money'],
      ['Jar', '^jar$|jar ?(?:app|gold)|change ?jar\\w*'], ['Digital gold', '(?:digital|safe|jupiter|paytm|phone ?pe|g(?:oogle ?)?pay) ?gold|augmont\\w*|mmtc\\W?pamp|gullak'],
      ['NPS', 'nps|national ?pension\\w*'], ['PPF', 'ppf|public ?provident'],
      // Fund houses.
      ['Aditya Birla Sun Life', '(?:birla|ab) ?sun ?life\\w*|absl\\w*|bsl ?mf\\w*|birla ?(?:sl ?)?(?:mf|mutual|amc)\\w*|aditya ?birla ?capital'],
      fund('SBI', 'sbi'), fund('HDFC', 'hdfc'), fund('ICICI Prudential', 'icici ?pru(?:dential)?|i ?pru'), fund('Axis', 'axis'), fund('Kotak', 'kotak(?: ?mahindra)?'),
      fund('UTI', 'uti'), fund('Quant', 'quant'), fund('DSP', 'dsp(?: ?black ?rock)?'), fund('Tata', 'tata'), fund('Bandhan', 'bandhan|idfc(?: ?first)?'), fund('Edelweiss', 'edelweiss'),
      fund('LIC', 'lic'), fund('Sundaram', 'sundaram'), fund('HSBC', 'hsbc'), fund('Navi', 'navi'), fund('Union', 'union'), fund('Bajaj Finserv', 'bajaj(?: ?finserv)?'),
      fund('Baroda BNP Paribas', 'baroda(?: ?bnp(?: ?paribas)?)?'), fund('Nippon India', '(?:reliance ?)?nippon(?: ?life)?(?: ?india)?|reliance'), ['Nippon India Mutual Fund', 'nippon ?india'],
      fund('Parag Parikh', 'parag ?parikh'), ['Parag Parikh Mutual Fund', 'ppfas\\w*|parag ?parikh ?(?:flexi|fin)\\w*'], ['Mirae Asset', 'mirae\\w*(?: ?asset)?'], ['Canara Robeco', 'canara ?robeco\\w*'],
      ['Motilal Oswal', 'motilal ?oswal(?! ?home)\\w*'], ['Franklin Templeton', 'franklin ?templeton\\w*'], ['Invesco', 'invesco\\w*'], ['PGIM India', 'pgim\\w*(?: ?india)?'],
      ['Mahindra Manulife', 'mahindra ?manulife'], ['Jio BlackRock', 'jio ?black ?rock\\w*'],
      // Registrars, exchanges and clearing houses that collect SIPs for every fund house.
      ['CAMS', 'cams(?: ?(?:online|pay|india)\\w*)?'], ['KFintech', 'k ?fin ?tech\\w*|karvy\\w*'],
      ['Indian Clearing Corp', 'indian ?clearing ?corp\\w*|iccl\\w*|nse ?clearing|nsccl\\w*'],
      ['Mutual fund', '\\w*mutual ?funds?|mf ?u(?:tilit\\w*)?|mf ?central|cmpf|nse ?n?mf\\w*|bse ?star\\w*(?: ?mf)?|bse(?: ?(?:ltd|limited))?|(?:bill ?desk|razor ?pay|rzp|pay ?u|cash ?free) ?mf\\w*'],
    ],
    Insurance: [
      ['HDFC Life', 'hdfc ?life'], ['HDFC ERGO', 'hdfc ?ergo'], ['ICICI Prudential', 'icici ?pru(?:dential)?'], ['ICICI Lombard', 'icici ?lombard'],
      ['SBI Life', 'sbi ?life'], ['SBI General', 'sbi ?general'], ['Max Life', '(?:axis ?)?max ?life'], ['Tata AIA', 'tata ?aia'], ['Tata AIG', 'tata ?aig'],
      ['Bajaj Allianz', 'bajaj ?allianz'],
    ],
    Bills: [
      ['LIC Housing Finance', 'lic ?h(?:ousing|fl).*'], ['Tata Power', 'tata ?power\\w*'], ['Tata Play', 'tata ?(?:play|sky)'],
      ['Adani Electricity', 'adani ?electricity\\w*'], ['HP Gas', 'hp ?gas'], ['Bharat Gas', 'bharat ?gas'], ['Indane Gas', 'indane\\w*'],
      ['Jio', 'reliance ?jio\\w*|jio(?: ?(?:fiber|prepaid|postpaid|recharge|inapp\\w*))?'],
    ],
    Fuel: [['Jio-bp', 'jio ?bp']],
    Healthcare: [['Tata 1mg', '(?:tata ?)?1 ?mg(?: \\w+)?']],
    Food: [['Starbucks', '(?:tata ?)?starbucks']],
    Shopping: [['Reliance Digital', 'reliance ?digital'], ['Reliance Trends', 'reliance ?trends'], ['Tata CLiQ', 'tata ?cliq']],
  },
  {
    Food: [
      ['Swiggy', 'swiggy\\w*|bundl ?technologies'], ['Zomato', 'zomato\\w*|eternal ?(?:ltd|limited)'], ["Domino's", "domino'?s\\w*|jubilant ?food\\w*"],
      ["McDonald's", "mc ?donald'?s?|hardcastle ?rest\\w*"], ['KFC', 'kfc|devyani ?international'], ['Pizza Hut', 'pizza ?hut'], ['Burger King', 'burger ?king'],
      ['Subway', 'subway'], ['Cafe Coffee Day', 'cafe ?coffee ?day'], ['Chaayos', 'chaayos'], ["Haldiram's", "haldiram'?s?"], ['Barbeque Nation', 'barbeque ?nation'],
      ['EatSure', 'eatsure|rebel ?foods|faasos|behrouz\\w*'], ['EatClub', 'eat ?club|box8'], ['Third Wave Coffee', 'third ?wave ?coffee'], ['Blue Tokai', 'blue ?tokai\\w*'],
    ],
    Groceries: [
      ['Blinkit', 'blinkit\\w*|grofers\\w*'], ['Zepto', 'zepto\\w*|kiranakart\\w*'], ['BigBasket', 'big ?basket\\w*|bb ?(?:daily|now)|innovative ?retail'],
      ['DMart', 'd ?mart|avenue ?(?:super ?marts?|e ?commerce)'], ['More', 'more ?(?:retail|supermarket|megastore|hypermarket)'], ["Spencer's", "spencer'?s ?retail|spencer'?s"],
      ['Reliance Retail', 'reliance ?(?:fresh|smart|retail)\\w*'], ["Nature's Basket", "nature'?s ?basket"], ['Star Bazaar', 'star ?bazaar'], ['Ratnadeep', 'ratnadeep'],
      ['Country Delight', 'country ?delight'], ['Milkbasket', 'milk ?basket'], ['Licious', 'licious'], ['FreshToHome', 'fresh ?to ?home'],
    ],
    Travel: [
      ['Uber', 'uber(?: ?(?:india|rides|trip|bv)\\w*)?'], ['Ola', 'ola(?: ?(?:cabs|money|electric))?|ani ?technologies'], ['Rapido', 'rapido|roppen\\w*'],
      ['IRCTC', 'irctc\\w*|indian ?railways?'], ['redBus', 'red ?bus\\w*'], ['MakeMyTrip', 'make ?my ?trip\\w*'], ['Goibibo', 'goibibo\\w*'],
      ['IndiGo', 'indigo(?! ?paints)|interglobe\\w*'], ['Air India', 'air ?india(?: ?express)?'], ['SpiceJet', 'spice ?jet'], ['Akasa Air', 'akasa ?air|akasa'],
      ['Cleartrip', 'clear ?trip'], ['ixigo', 'ixigo|le ?travenues'], ['EaseMyTrip', 'ease ?my ?trip'], ['OYO', 'oyo(?: ?rooms)?|oravel\\w*'], ['Airbnb', 'airbnb'],
      ['Booking.com', 'booking ?com'], ['Agoda', 'agoda'], ['FASTag', '\\w*fast ?t?ag\\w*|netc|nhai'], ['BluSmart', 'blu ?smart'], ['AbhiBus', 'abhi ?bus'], ['Park+', 'park ?plus'],
      ['Metro', 'metro ?rail\\w*|(?:delhi|namma|hyderabad|mumbai|pune|chennai) ?metro|dmrc|bmrcl'],
    ],
    Fuel: [
      ['Indian Oil', 'indian ?oil\\w*|iocl'], ['HPCL', 'hindustan ?petroleum\\w*|hpcl|hp ?pay'], ['BPCL', 'bharat ?petroleum\\w*|bpcl'],
      ['Shell', 'shell(?: ?(?:india|petrol|station|fuel)\\w*)?'], ['Nayara Energy', 'nayara\\w*'],
    ],
    Healthcare: [
      ['Apollo', 'apollo ?(?:pharmac\\w*|hospitals?|clinics?|diagnostics?|24\\D*7|health\\w*)'], ['MedPlus', 'med ?plus\\w*'], ['PharmEasy', 'pharm ?easy\\w*'],
      ['Netmeds', 'netmeds\\w*'], ['Practo', 'practo\\w*'], ['Dr Lal PathLabs', 'dr ?lal ?path\\w*'], ['Thyrocare', 'thyrocare\\w*'], ['Fortis', 'fortis(?: ?(?:health|hosp|la ?femme)\\w*)?'],
      ['Manipal Hospitals', 'manipal ?hosp\\w*'], ['Max Healthcare', 'max ?(?:healthcare|hosp\\w*|super\\w*)'], ['Healthians', 'healthians'], ['cult.fit', 'cult ?fit|cure ?fit\\w*'],
    ],
    Shopping: [
      ['Amazon', 'amazon\\w*|amzn\\w*'], ['Flipkart', 'flipkart\\w*'], ['Myntra', 'myntra\\w*'], ['AJIO', 'ajio\\w*'], ['Meesho', 'meesho\\w*|fashnear\\w*'],
      ['Nykaa', 'nykaa\\w*|fsn ?e ?commerce'], ['Croma', 'croma\\w*|infiniti ?retail'], ['Vijay Sales', 'vijay ?sales'], ['Decathlon', 'decathlon\\w*'], ['IKEA', 'ikea\\w*'],
      ['Lifestyle', 'lifestyle(?: ?(?:stores?|international))?'], ['Max Fashion', 'max ?(?:retail|fashions?)'], ['Shoppers Stop', "shopper'?s ?stop"], ['Westside', 'westside'], ['Zudio', 'zudio'], ['Pantaloons', 'pantaloons'],
      ['Uniqlo', 'uniqlo'], ['Zara', 'zara(?: india)?'], ['Snapdeal', 'snapdeal'], ['Lenskart', 'lenskart\\w*'], ['Tanishq', 'tanishq'], ['FirstCry', 'first ?cry\\w*'],
      ['Pepperfry', 'pepperfry'], ['Motorola', 'motorola'], ['Samsung', 'samsung\\w*'], ['Apple Store', 'apple ?(?:store|india)'],
    ],
    Bills: [
      ['Airtel', '(?:bharti ?)?airtel\\w*'], ['Vi', 'vodafone\\w*(?: ?idea)?|vi ?(?:prepaid|postpaid)'], ['BSNL', 'bsnl'], ['ACT Fibernet', 'act ?(?:fibernet|broadband)|atria ?convergence'],
      ['Hathway', 'hathway\\w*'], ['Dish TV', 'dish ?tv'], ['Torrent Power', 'torrent ?(?:power|gas)\\w*'], ['BESCOM', 'bescom'], ['MSEDCL', 'msedcl|mahavitaran|mahadiscom'], ['TNEB', 'tneb|tangedco'], ['BSES', 'bses\\w*'],
      ['Mahanagar Gas', 'mahanagar ?gas'], ['Indraprastha Gas', 'indraprastha ?gas|igl'], ['BillDesk', 'bill ?desk\\w*|bharat ?bill ?pay\\w*|bbps'],
      ['Bajaj Finance', 'bajaj ?fin\\w*'], ['Google One', 'google ?(?:one|storage|cloud|workspace)'],
    ],
    Rent: [['NoBroker', 'no ?broker\\w*'], ['RedGirraffe', 'red ?girr?affe']],
    Entertainment: [
      ['Netflix', 'netflix\\w*'], ['Spotify', 'spotify\\w*'], ['Hotstar', '(?:jio ?)?hotstar\\w*|disney\\w*'], ['SonyLIV', 'sony ?liv'], ['ZEE5', 'zee ?5'],
      ['Apple', 'apple ?(?:media|services|com|music|bill\\w*)|itunes\\w*'], ['BookMyShow', 'book ?my ?show\\w*|big ?tree'], ['PVR INOX', 'pvr\\w*|inox\\w*'],
      ['Cinepolis', 'cinepolis\\w*'], ['Steam', 'steam ?(?:games|purchase|powered\\w*)|valve'], ['PlayStation', 'playstation\\w*'], ['JioSaavn', '(?:jio ?)?saavn'],
    ],
    Education: [
      ["BYJU'S", "byju'?s?"], ['Unacademy', 'unacademy\\w*'], ['Coursera', 'coursera\\w*'], ['Udemy', 'udemy\\w*'], ['Vedantu', 'vedantu\\w*'],
      ['Physics Wallah', 'physics ?wallah'], ['upGrad', 'upgrad\\w*'],
    ],
    Insurance: [
      ['LIC', 'lic(?: ?(?:of ?india|premium))?|life ?insurance ?corp\\w*'], ['Star Health', 'star ?health\\w*'], ['Niva Bupa', 'niva ?bupa'], ['ACKO', 'acko\\w*'],
      ['Digit Insurance', 'go ?digit|digit ?insurance'], ['Policybazaar', 'policy ?bazaar'], ['Care Health', 'care ?health'],
    ],
    // Wallets and payment gateways say nothing about what was bought.
    Other: [['Paytm', 'paytm|one ?97\\w*'], ['PhonePe', 'phone ?pe'], ['Razorpay', 'razorpay\\w*'], ['MobiKwik', 'mobikwik'], ['Urban Company', 'urban ?(?:company|clap)']],
  },
];
const MERCHANTS = TABLE.flatMap((part) => Object.entries(part).flatMap(([category, list]) =>
  list.map(([name, pattern]) => ({ name, match: word(pattern), category: category as Category }))));
const BY_NAME = new Map(MERCHANTS.map((m) => [m.name, m.category]));

// Most text names no merchant: one look says so, instead of one per merchant.
const ANY = word(MERCHANTS.map((m) => m.match.source).join('|'));

// Brands that are also people's names: a payee called "Zara Khan" is not a shop.
const ALSO_NAMES = ['Zara', 'Tanishq', 'Ola', 'Kuvera', 'Fortis'];

/** Canonical name of a well-known merchant found in the text. `payee`: the text may hold a person's name or handle. */
export const knownMerchant = (text: string, payee = false, only?: Category) => {
  const plain = text.replace(/[._]/g, ' ').trim();
  if (!ANY.test(plain)) return null;
  return MERCHANTS.find((m) => {
    if (only && m.category !== only) return false;
    const found = m.match.exec(plain)?.[0];
    return found && (!payee || !ALSO_NAMES.includes(m.name) || found.length === plain.length);
  })?.name ?? null;
};

const KEYWORDS: [Category, RegExp][] = ([
  ['Insurance', 'insurance|assurance'],
  ['Investments', 'securities|broking|stock ?brok\\w+|asset ?management|mutual ?funds?'],
  ['Fuel', 'petrol|petroleum|petro|fuels?|filling|service ?station|gas ?station'],
  ['Healthcare', 'medicals?|medicos?|medicines?|pharmac(?:y|ies|eutical\\w*)|pharma|chemists?|hospitals?|clinics?|polyclinic|diagnostics?|dental|labs?|laborator(?:y|ies)|opticals?|opticians?|health ?care|nursing ?home|physiotherapy|ayurved\\w*|gym|fitness'],
  ['Education', 'schools?|college|university|academy|institutes?|classes|coaching|tuitions?|education\\w*|vidyalaya|vidya ?mandir|books'],
  ['Groceries', 'super ?markets?|hyper ?markets?|super ?bazaa?r|grocer(?:y|ies)|kirana|provisions?|general ?stores?|departmental ?stores?|vegetables?|fruits?|dairy|milk'],
  ['Food', 'restaurants?|restro|hotels?|cafe|caffe|bakery|bakers|bakes|sweets|foods?|kitchens?|dhaba|biryani|tea|juices?|caterers|catering|coffee|pizza|burgers?|mess|tiffins?|chaat|snacks|ice ?creams?|bar|wines|brewery|eatery'],
  ['Travel', 'travels|tours|tourism|cabs?|taxi|airlines?|airways|parking|toll|railways?|transport|resorts?|lodge'],
  ['Entertainment', 'cinemas?|theatres?|multiplex|gaming|games|entertainments?'],
  ['Rent', 'rent|rentals?|realty|co ?living|hostels?'],
  ['Bills', 'electricity|electric ?supply|broadband|telecom|internet|municipal\\w*|water|recharge|gas|finance|finserv'],
  ['Shopping', 'electronics|electricals?|mobiles?|textiles?|garments|fashions?|jewell?ers|jewell?ery|footwear|shoes|furnitures?|hardwares?|stationer(?:y|s)|gifts|marts?|stores?|bazaa?r|collections?|boutique|sarees?|silks|traders|shop|shoppe|mall|emporium|cosmetics|toys|sports'],
] as [Category, string][]).map(([category, pattern]) => [category, word(pattern)]);

const COMPANY = word('ltd|limited|pvt|private|llp|inc|corp|corporation|company|enterprises?|industries|technologies|solutions|services?|systems|agenc(?:y|ies)|trading|foundation|trust|society|motors|automobiles?|garage|salon|spa|parlou?r|laundry|logistics|couriers?|printers|studios?|cent(?:er|re)|corner|ventures|infotech|software|associates|bank');

/** What a name itself says it sells. */
export const kindOf = (text: string) => KEYWORDS.find(([, match]) => match.test(text))?.[0];
/** True when the words themselves say this is a business and not a person. */
export const isBusiness = (text: string) => COMPANY.test(text) || Boolean(kindOf(text));

/** They collect for others, so what was paid for is in the rest of the narration. */
export const GATEWAYS = ['Paytm', 'PhonePe', 'Razorpay', 'MobiKwik', 'BillDesk'];
export const AUTOMATIC = /\be?-?n?ach\b|\becs\b|mandate|\bautopay\b/i;
/** The narration of an automatic debit calls it a fund instalment. "MF" is also microfinance, hence the loan words.
 *  Only SEBI-registered brokers and funds are given "@valid..." UPI handles. */
export const saysFund = (text: string, automatic = AUTOMATIC.test(text)) => /@valid[a-z]/i.test(text)
  || (automatic && /\b(?:sip|mf|mutual ?funds?|elss)\b/i.test(text) && !/\b(?:loans?|emi|micro ?fin\w*|insurance|premium|charges?|chrgs?)\b/i.test(text));

// Names redact.ts gives to things that are not a merchant.
const LABELS: Record<string, Category> = {
  'ATM withdrawal': 'Cash', 'Cash deposit': 'Transfers', 'Credit card payment': 'Transfers', 'Own account transfer': 'Transfers',
  Salary: 'Income', Interest: 'Income', Dividend: 'Income', 'Fixed deposit': 'Investments', 'Loan EMI': 'Bills', 'Bank charges': 'Bills',
};
/** One name for many unrelated payments, so a learned rule must never be attached to these. */
export const GENERIC = ['Transfer to person', 'Transfer from person', 'Bank payment', 'Bank credit', 'Card purchase', 'Automatic payment', 'Cheque'];

export function categorize(merchant: string, narration: string, direction: ParsedTxn['direction'], rules: MerchantRules): Category {
  const generic = GENERIC.includes(merchant);
  const credit = direction === 'credit';
  if (credit && /\b(?:salary|payroll)\b/i.test(narration)) return 'Income'; // even from a well-known shop
  if (!generic && Object.hasOwn(rules, merchant)) return rules[merchant];
  if (Object.hasOwn(LABELS, merchant)) return LABELS[merchant];
  const known = BY_NAME.get(merchant);
  // Loans paid out and insurance claims are not refunds of a bill.
  if (credit && (known === 'Bills' || known === 'Insurance') && /\b(?:neft|rtgs|imps|n?ach)\b/i.test(narration.slice(0, 30))) return 'Transfers';
  if (known) return known;
  // An unexplained credit must neither look like income nor cancel out real spending, unless it says it is a refund.
  if (generic) return credit ? (/^\W*(?:rev|refund|rvsl|crv)/i.test(narration) ? 'Other' : 'Transfers') : /\brent\b/i.test(narration) ? 'Rent' : 'Other';
  if (credit && /\b(?:neft|rtgs|imps|n?ach)\b/i.test(narration.slice(0, 30))) return 'Income';
  return kindOf(merchant) ?? (!credit && saysFund(narration) ? 'Investments' : 'Other');
}
