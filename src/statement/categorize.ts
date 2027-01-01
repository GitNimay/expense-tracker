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
    Loans: [['Aditya Birla Capital', 'aditya ?birla ?(?:fin|housing|home)\\w*|aditya ?birla ?capital(?!.*\\b(?:sip|mf|mutual|amc|sun ?life))|abh?fl']],
    Shopping: [['Aditya Birla Fashion', 'aditya ?birla ?(?:fashion|retail|lifestyle)\\w*|abfrl']],
  },
  {
    Groceries: [['Swiggy Instamart', 'swiggy ?instamart\\w*|instamart'], ['JioMart', 'jio ?mart']],
    Subscriptions: [['Prime Video', 'amazon ?prime\\w*|prime ?video'], ['YouTube', '(?:google ?)?youtube\\w*'], ['Google Play', 'google ?play\\w*'], ['Google One', 'google ?(?:one|storage|cloud|workspace)']],
    'Card bills': [['CRED', 'cred(?: club)?|dreamplug\\w*'], ['Credit card payment', 'sbi ?cards?(?: and payment.*)?|credit ?cards?(?! ?(?:fees?|annual|ch\\w*g|late|int)\\w*)']],
    // Before the banks, insurers and fund houses they share a name with.
    Loans: [
      ['Bajaj Finance', 'bajaj ?fin(?!serv ?(?:mf|mutual|amc|asset|health))\\w*'], ['Tata Capital', 'tata ?capital\\w*'], ['HDB Financial', 'hdb ?fin\\w*'], ['L&T Finance', 'l ?(?:&|and|n)? ?t ?fin\\w*'],
      ['LIC Housing Finance', 'lic ?h(?:ousing|fl).*'], ['PNB Housing', 'pnb ?h(?:ousing|fl)\\w*'], ['Muthoot', 'muthoot\\w*'], ['Manappuram', 'manappuram\\w*'], ['Cholamandalam', 'chola(?:mandalam)? ?(?:inv|fin)\\w*|cholamandalam(?! ?ms)'],
      ['Shriram Finance', 'shriram ?(?:fin|transport|city)\\w*'], ['Mahindra Finance', 'mahindra ?(?:and ?mahindra ?)?fin\\w*'], ['Hero FinCorp', 'hero ?fin\\w*'], ['IIFL Finance', 'iifl ?(?:fin|home)\\w*'], ['Home Credit', 'home ?credit\\w*'],
      ['KreditBee', 'kredit ?bee\\w*|krazybee\\w*'], ['Fibe', 'early ?salary|social ?worth\\w*'], ['Navi Loans', 'navi ?(?:fin|loan)\\w*'], ['MoneyView', 'money ?view\\w*|whizdm\\w*'], ['LazyPay', 'lazy ?pay'], ['Simpl', 'get ?simpl|simpl ?(?:pay|tech)\\w*'],
      ['DMI Finance', 'dmi ?fin\\w*'], ['Poonawalla Fincorp', 'poonawalla ?fin\\w*'], ['Aavas', 'aavas\\w*'], ['Education loan', 'credila|avanse\\w*'],
    ],
    Taxes: [['Income tax', 'income ?tax\\w*|itd ?tax\\w*|cbdt|direct ?tax\\w*|tin ?nsdl'], ['GST', 'gst ?(?:payment|challan)|cbic'], ['Property tax', 'property ?tax']],
    Investments: [
      ['HDFC Securities', 'hdfc ?sec(?:urities)?'], ['ICICI Direct', 'icici ?(?:direct|sec(?:urities)?)'], ['Kotak Securities', 'kotak ?sec(?:urities)?'],
      // Apps and brokers.
      ['Zerodha', 'zerodha\\w*'], ['Groww', 'groww\\w*|nextbillion\\w*'], ['Upstox', 'upstox\\w*|rksv\\w*'], ['Angel One', 'angel ?(?:one|broking)'], ['Kuvera', 'kuvera'],
      ['INDmoney', 'ind ?(?:money|stocks|wealth)|finzoom'], ['smallcase', 'smallcase'], ['ET Money', 'et ?money\\w*|moneygoals\\w*'], ['Paytm Money', 'paytm ?money'], ['5paisa', '5 ?paisa'],
      ['Dhan', '^dhan$|dhan ?(?:hq|brk|stocks?)|raise ?securities|moneylicious\\w*'], ['Fyers', 'fyers\\w*'], ['Sharekhan', 'sharekhan\\w*'], ['Shoonya', 'shoonya|finvasia\\w*'],
      ['Scripbox', 'scripbox\\w*'], ['FundsIndia', 'funds ?india'], ['Axis Direct', 'axis ?(?:direct|sec(?:urities)?)'], ['Wint Wealth', 'wint ?wealth'], ['Stable Money', 'stable ?money'],
      ['IIFL Securities', 'iifl ?(?:sec|capital|wealth)\\w*'], ['Alice Blue', 'alice ?blue\\w*'], ['Geojit', 'geojit\\w*'], ['mStock', 'm ?stock'], ['Share.Market', 'share ?market|phone ?pe ?wealth\\w*'], ['Tickertape', 'ticker ?tape'],
      ['CoinDCX', 'coin ?dcx|neblio\\w*'], ['CoinSwitch', 'coin ?switch\\w*|bitcipher\\w*'], ['Mudrex', 'mudrex'], ['Grip Invest', 'grip ?invest\\w*'], ['Sukanya Samriddhi', 'sukanya ?sam\\w*|ssy'],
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
      ['WhiteOak', 'white ?oak\\w*'], ['JM Financial', 'jm ?fin\\w*'], ['360 ONE', '360 ?one'], ['Mahindra Manulife', 'mahindra ?manulife'], ['Jio BlackRock', 'jio ?black ?rock\\w*'],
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
      ['Tata Power', 'tata ?power\\w*'], ['Tata Play', 'tata ?(?:play|sky)'],
      ['Adani Electricity', 'adani ?electricity\\w*'], ['HP Gas', 'hp ?gas|hpcl ?lpg'], ['Bharat Gas', 'bharat ?gas'], ['Indane Gas', 'indane\\w*'],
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
      ['Wow! Momo', 'wow ?!? ?momos?'], ['Tim Hortons', 'tim ?hortons'], ['Dunkin', "dunkin'?\\w*"], ['Baskin Robbins', 'baskin ?robbins|graviss'], ['Naturals Ice Cream', 'naturals? ?ice ?cream'], ['Burger Singh', 'burger ?singh'],
      ['Popeyes', 'popeyes'], ['Taco Bell', 'taco ?bell'], ["Nando's", "nando'?s"], ['Bikanervala', 'bikaner(?:v|w)ala'], ['Saravana Bhavan', 'sara?vana ?bhavan'], ['Chai Point', 'chai ?point'], ['Magicpin', 'magicpin'], ['Dineout', 'dine ?out'],
      ['Theobroma', 'theobroma'], ['Monginis', 'monginis'], ['FreshMenu', 'fresh ?menu'], ['EatFit', 'eat ?fit'], ['Paradise Biryani', 'paradise ?(?:food|biryani)\\w*'],
      ['EatSure', 'eatsure|rebel ?foods|faasos|behrouz\\w*'], ['EatClub', 'eat ?club|box8'], ['Third Wave Coffee', 'third ?wave ?coffee'], ['Blue Tokai', 'blue ?tokai\\w*'],
    ],
    Groceries: [
      ['Blinkit', 'blinkit\\w*|grofers\\w*'], ['Zepto', 'zepto\\w*|kiranakart\\w*'], ['BigBasket', 'big ?basket\\w*|bb ?(?:daily|now)|innovative ?retail'],
      ['DMart', 'd ?mart|avenue ?(?:super ?marts?|e ?commerce)'], ['More', 'more ?(?:retail|supermarket|megastore|hypermarket)'], ["Spencer's", "spencer'?s ?retail|spencer'?s"],
      ['Reliance Retail', 'reliance ?(?:fresh|smart|retail)\\w*'], ["Nature's Basket", "nature'?s ?basket"], ['Star Bazaar', 'star ?bazaar'], ['Ratnadeep', 'ratnadeep'],
      ['Amul', 'amul(?: ?(?:parlou?r|dairy|milk|store|india|ice ?cream|preferred\\w*))?'], ['Mother Dairy', 'mother ?dairy\\w*'], ['Nandini Milk', 'nandini ?(?:milk|parlou?r)'], ['Heritage Foods', 'heritage ?(?:foods|fresh)'], ['Safal', 'safal ?(?:mother|veg|fruit)\\w*'],
      ['Smart Bazaar', 'smart ?bazaa?r|big ?bazaa?r'], ['Vishal Mega Mart', 'vishal ?mega ?mart'], ['Lulu Hypermarket', 'lulu ?(?:hyper\\w*|international)'], ['Spar', 'spar ?(?:hyper\\w*|india)'], ['Metro Cash & Carry', 'metro ?cash\\w*'],
      ['FirstClub', 'first ?club'], ['Otipy', 'otipy'], ['Ninjacart', 'ninja ?cart'], ['Dunzo', 'dunzo\\w*'], ['Flipkart Minutes', 'flipkart ?(?:minutes|grocery)'],
      ['Country Delight', 'country ?delight'], ['Milkbasket', 'milk ?basket'], ['Licious', 'licious'], ['FreshToHome', 'fresh ?to ?home'],
    ],
    Travel: [
      ['Uber', 'uber(?: ?(?:india|rides|trip|bv)\\w*)?'], ['Ola', 'ola(?: ?(?:cabs|money|electric))?|ani ?technologies'], ['Rapido', 'rapido|roppen\\w*'],
      ['IRCTC', 'irctc\\w*|indian ?railways?'], ['redBus', 'red ?bus\\w*'], ['MakeMyTrip', 'make ?my ?trip\\w*'], ['Goibibo', 'goibibo\\w*'],
      ['IndiGo', 'indigo(?! ?paints)|interglobe\\w*'], ['Air India', 'air ?india(?: ?express)?'], ['SpiceJet', 'spice ?jet'], ['Akasa Air', 'akasa ?air|akasa'],
      ['Cleartrip', 'clear ?trip'], ['ixigo', 'ixigo|le ?travenues'], ['EaseMyTrip', 'ease ?my ?trip'], ['OYO', 'oyo(?: ?rooms)?|oravel\\w*'], ['Airbnb', 'airbnb'],
      ['Booking.com', 'booking ?com'], ['Agoda', 'agoda'], ['FASTag', '\\w*fast ?t?ag\\w*|netc|nhai|ihmcl'], ['BluSmart', 'blu ?smart'], ['AbhiBus', 'abhi ?bus'], ['Park+', 'park ?(?:plus|\\+)'], ['Chalo', 'chalo ?(?:bus|card|mobility)\\w*'], ['Namma Yatri', 'namma ?yatri|juspay ?mobility'], ['inDrive', 'in ?drive(?!\\w)'],
      ['Yulu', 'yulu(?: ?bikes?)?'], ['Zoomcar', 'zoom ?car'], ['Bounce', 'bounce ?(?:infinity|scooter|rental)\\w*|wicked ?ride'], ['Vistara', 'vistara'], ['Yatra', 'yatra ?(?:online|com)'], ['Savaari', 'savaari\\w*'], ['ConfirmTkt', 'confirm ?tkt|railyatri'],
      ['State transport', 'ksrtc|msrtc|gsrtc|tsrtc|tgsrtc|apsrtc|upsrtc|rsrtc|tnstc|setc|bmtc|pmpml'], ['Taj Hotels', 'taj ?(?:hotels?|resorts?)|indian ?hotels ?co\\w*'], ['Treebo', 'treebo'], ['FabHotels', 'fab ?hotels?'], ['Zostel', 'zostel'],
      ['Metro', 'metro ?rail\\w*|(?:delhi|namma|hyderabad|mumbai|pune|chennai) ?metro|dmrc|bmrcl'],
    ],
    Fuel: [
      ['Indian Oil', 'indian ?oil\\w*|iocl'], ['HPCL', 'hindustan ?petroleum\\w*|hpcl|hp ?pay'], ['BPCL', 'bharat ?petroleum\\w*|bpcl'],
      ['CNG', 'cng|(?:indraprastha|mahanagar|gujarat|adani) ?cng'], ['EV charging', 'statiq|chargezone|charge ?zone|ather ?(?:energy|grid)|zeon ?charging'],
      ['Shell', 'shell(?: ?(?:india|petrol|station|fuel)\\w*)?'], ['Nayara Energy', 'nayara\\w*'],
    ],
    Healthcare: [
      ['Apollo', 'apollo ?(?:pharmac\\w*|hospitals?|clinics?|diagnostics?|24\\D*7|health\\w*)'], ['MedPlus', 'med ?plus\\w*'], ['PharmEasy', 'pharm ?easy\\w*'],
      ['Netmeds', 'netmeds\\w*'], ['Practo', 'practo\\w*'], ['Dr Lal PathLabs', 'dr ?lal ?path\\w*'], ['Thyrocare', 'thyrocare\\w*'], ['Fortis', 'fortis(?: ?(?:health|hosp|la ?femme)\\w*)?'],
      ['Manipal Hospitals', 'manipal ?hosp\\w*'], ['Max Healthcare', 'max ?(?:healthcare|hosp\\w*|super\\w*)'], ['Healthians', 'healthians'], ['Truemeds', 'truemeds'], ['Wellness Forever', 'wellness ?forever'], ['Metropolis', 'metropolis ?(?:health|lab)\\w*'],
      ['SRL Diagnostics', '(?:srl|agilus) ?diag\\w*'], ['Vijaya Diagnostic', 'vijaya ?diag\\w*'], ['Narayana Health', 'narayana ?(?:health|hruda|nethra)\\w*'], ['Aster', 'aster ?(?:dm|pharm|clinic|hosp|medcity)\\w*'], ['Clove Dental', 'clove ?dental'],
      ['Orange Health', 'orange ?health'], ['MFine', 'mfine'], ['Pristyn Care', 'pristyn ?care'], ['Cloudnine', 'cloud ?nine ?hosp\\w*'],
    ],
    'Personal care': [
      ['cult.fit', 'cult ?fit|cure ?fit\\w*'], ["Gold's Gym", "gold'?s ?gym"], ['Anytime Fitness', 'anytime ?fitness'], ['HealthifyMe', 'healthify ?me'],
      ['Lakme Salon', 'lakme\\w*(?: ?\\w+)?'], ['Naturals Salon', 'naturals? ?(?:salon|unisex|beauty)'], ['Looks Salon', 'looks ?salon'], ['Enrich', 'enrich ?(?:salon|beauty|hair)\\w*'], ['Jawed Habib', 'jawed ?habib'], ['Green Trends', 'green ?trends'],
      ['VLCC', 'vlcc'], ['Yes Madam', 'yes ?madam'], ['Mamaearth', 'mama ?earth|honasa\\w*'], ['Nykaa', 'nykaa(?! ?fashion)\\w*|fsn ?e ?commerce'], ['Purplle', 'purplle\\w*'], ['The Man Company', 'the ?man ?company'], ['Bombay Shaving', 'bombay ?shaving'],
      ['Tumbledry', 'tumble ?dry'], ['UClean', 'u ?clean'],
    ],
    Shopping: [
      ['Amazon', 'amazon\\w*|amzn\\w*'], ['Flipkart', 'flipkart\\w*'], ['Myntra', 'myntra\\w*'], ['AJIO', 'ajio\\w*'], ['Meesho', 'meesho\\w*|fashnear\\w*'],
      ['Nykaa Fashion', 'nykaa ?fashion'], ['Croma', 'croma\\w*|infiniti ?retail'], ['Vijay Sales', 'vijay ?sales'], ['Decathlon', 'decathlon\\w*'],
      ['Lifestyle', 'lifestyle(?: ?(?:stores?|international))?'], ['Max Fashion', 'max ?(?:retail|fashions?)'], ['Shoppers Stop', "shopper'?s ?stop"], ['Westside', 'westside'], ['Zudio', 'zudio'], ['Pantaloons', 'pantaloons'],
      ['Uniqlo', 'uniqlo'], ['Zara', 'zara(?: india)?'], ['Snapdeal', 'snapdeal'], ['Lenskart', 'lenskart\\w*'], ['Tanishq', 'tanishq'], ['FirstCry', 'first ?cry\\w*'],
      ['Tata Neu', 'tata ?neu'], ['Jio Retail', 'jio ?retail'], ['Blue Stone', 'blue ?stone'], ['CaratLane', 'carat ?lane'], ['Kalyan Jewellers', 'kalyan ?jewel\\w*'], ['Malabar Gold', 'malabar ?gold\\w*'], ['Joyalukkas', 'joy ?alukkas'], ['GIVA', 'giva ?jewel\\w*|indiejewel\\w*'],
      ['Titan', 'titan ?(?:company|world|eye|watch)\\w*'], ['Bata', 'bata ?(?:india|shoe|store)\\w*'], ['Nike', 'nike'], ['Adidas', 'adidas'], ['Puma', 'puma'], ['Skechers', 'skechers'], ['H&M', 'h ?(?:&|and) ?m(?: ?hennes.*)?|hennes\\w*'], ["Levi's", "levi'?s ?strauss|levi'?s"],
      ['Marks & Spencer', 'marks ?(?:&|and|n) ?spencer\\w*'], ['FabIndia', 'fab ?india'], ['Manyavar', 'manyavar|vedant ?fashions'], ['Biba', 'biba ?(?:app|fash|retail)\\w*'], ['Bewakoof', 'bewakoof'], ['The Souled Store', 'souled ?store'], ['Snitch', 'snitch'], ['Trends', 'trends ?(?:footwear|woman)'],
      ['boAt', 'boat ?lifestyle|imagine ?marketing'], ['Noise', 'nexxbase'], ['Poorvika', 'poorvika'], ['Sangeetha Mobiles', 'sangeetha ?mobiles?'], ['Lot Mobiles', 'lot ?mobiles?'], ['Crossword', 'crossword ?book\\w*'], ['Miniso', 'miniso'], ['Hamleys', 'hamleys'], ['OnePlus', 'one ?plus'], ['Xiaomi', 'xiaomi\\w*|mi ?(?:home|store)'],
      ['Indiamart', 'india ?mart'], ['Motorola', 'motorola'], ['Samsung', 'samsung\\w*'], ['Apple Store', 'apple ?(?:store|india)'],
    ],
    Home: [
      ['Urban Company', 'urban ?(?:company|clap)\\w*'], ['IKEA', 'ikea\\w*'], ['Pepperfry', 'pepperfry|trendsutra'], ['Home Centre', 'home ?cent(?:re|er)'], ['Wakefit', 'wakefit\\w*'], ['Sleepwell', 'sleep ?well'], ['Livspace', 'livspace\\w*'], ['HomeLane', 'home ?lane'],
      ['Nilkamal', 'nilkamal\\w*'], ['Godrej Interio', 'godrej ?interio'], ['Asian Paints', 'asian ?paints\\w*'], ['Snabbit', 'snabbit'], ['Pronto', 'pronto ?(?:home|help|clean)\\w*'], ['MyGate', 'my ?gate'], ['NoBrokerHood', 'no ?broker ?hood'], ['ApnaComplex', 'apna ?complex'], ['ADDA', 'adda ?(?:io|apartment)|3 ?five ?8'],
      ['Porter', '^porter$|smart ?shift ?logistics\\w*'], ['Furlenco', 'furlenco|house ?of ?kieraya'], ['Rentomojo', 'rentomojo|edunetwork\\w*'],
    ],
    Bills: [
      ['Airtel', '(?:bharti ?)?airtel\\w*'], ['Vi', 'vodafone\\w*(?: ?idea)?|vi ?(?:prepaid|postpaid)'], ['BSNL', 'bsnl'], ['ACT Fibernet', 'act ?(?:fibernet|broadband)|atria ?convergence'],
      ['Hathway', 'hathway\\w*'], ['Dish TV', 'dish ?tv'], ['Torrent Power', 'torrent ?(?:power|gas)\\w*'], ['BESCOM', 'bescom'], ['MSEDCL', 'msedcl|mahavitaran|mahadiscom'], ['TNEB', 'tneb|tangedco'], ['BSES', 'bses\\w*'],
      ['CESC', 'cesc'], ['Electricity board', 'uppcl|pspcl|jvvnl|dhbvn|uhbvn|dgvcl|mgvcl|ugvcl|pgvcl|tgspdcl|tsspdcl|apspdcl|apepdcl|apcpdcl|tsnpdcl|kseb\\w*|wbsedcl|mpez|mppkvvcl|nbpdcl|sbpdcl|jbvnl|hescom|gescom|mescom|cesco?m|best ?undertaking'],
      ['Water board', 'bwssb|hmwssb|(?:delhi|mumbai|chennai) ?(?:jal ?board|water|metro ?water)\\w*'], ['Gujarat Gas', 'gujarat ?gas'], ['Adani Gas', 'adani ?(?:total ?)?gas'], ['GAIL Gas', 'gail ?gas'], ['LPG', 'lpg'],
      ['Excitel', 'excitel\\w*'], ['Tikona', 'tikona\\w*'], ['You Broadband', 'you ?broadband'], ['Spectra', 'spectra ?(?:net|isp)'], ['Asianet', 'asianet\\w*'], ['DEN', 'den ?(?:networks?|broadband|cable)'], ['Sun Direct', 'sun ?direct'], ['d2h', 'd2h|videocon ?d2h'], ['Truecaller', 'truecaller'],
      ['Mahanagar Gas', 'mahanagar ?gas'], ['Indraprastha Gas', 'indraprastha ?gas|igl'], ['BillDesk', 'bill ?desk\\w*|bharat ?bill ?pay\\w*|bbps'],
    ],
    Rent: [['NoBroker', 'no ?broker(?! ?hood)\\w*'], ['RedGirraffe', 'red ?girr?affe'], ['Stanza Living', 'stanza ?living'], ['Zolo', 'zolo ?stays?'], ['NestAway', 'nest ?away']],
    Subscriptions: [
      ['Netflix', 'netflix\\w*'], ['Spotify', 'spotify\\w*'], ['Hotstar', '(?:jio ?)?hotstar\\w*|disney\\w*'], ['SonyLIV', 'sony ?liv'], ['ZEE5', 'zee ?5'],
      ['Apple', 'apple ?(?:media|services|com|music|bill\\w*|one|tv)|itunes\\w*'], ['JioSaavn', '(?:jio ?)?saavn'], ['Gaana', 'gaana(?: ?\\w+)?'], ['Wynk', 'wynk'], ['Audible', 'audible\\w*'], ['Kuku FM', 'kuku ?(?:fm|tv)|mebigo\\w*'], ['Pocket FM', 'pocket ?fm'],
      ['ChatGPT', 'chat ?gpt\\w*|open ?ai\\w*'], ['Claude', 'claude ?(?:ai|subscription|pro)|anthropic\\w*'], ['GitHub', 'github\\w*'], ['Microsoft', 'microsoft\\w*|msbill\\w*|office ?365'], ['Adobe', 'adobe\\w*'], ['Canva', 'canva\\w*'], ['Notion', 'notion ?(?:labs|so)'], ['Dropbox', 'dropbox\\w*'], ['LinkedIn', 'linked ?in\\w*'],
      ['Crunchyroll', 'crunchyroll'], ['Discord', 'discord'], ['Aha', 'aha ?(?:ott|media|video)|arha ?media'], ['Sun NXT', 'sun ?nxt'], ['Times Prime', 'times ?prime'], ['Tinder', 'tinder'], ['Bumble', 'bumble'], ['GoDaddy', 'go ?daddy\\w*'], ['Hostinger', 'hostinger\\w*'], ['The Ken', 'the ?ken'], ['Medium', 'medium ?(?:com|monthly|corp)'],
    ],
    Entertainment: [
      ['BookMyShow', 'book ?my ?show\\w*|big ?tree'], ['District', 'district ?(?:by ?zomato|app|movie)|wasteland ?ent\\w*|orbgen\\w*'], ['PVR INOX', 'pvr\\w*|inox\\w*'],
      ['Cinepolis', 'cinepolis\\w*'], ['Steam', 'steam ?(?:games|purchase|powered\\w*)|valve'], ['PlayStation', 'playstation\\w*'], ['Xbox', 'xbox'], ['Insider', 'paytm ?insider|insider ?in'], ['Wonderla', 'wonderla\\w*'], ['Imagicaa', 'imagica+\\w*'],
      ['Smaaash', 'smaaash\\w*'], ['Timezone', 'time ?zone ?ent\\w*|timezone'], ['Dream11', 'dream ?11|sporta ?tech\\w*'], ['MPL', 'mobile ?premier ?league'], ['Playo', 'playo'],
    ],
    Gifts: [
      ['Ferns N Petals', 'ferns ?(?:n|and|&) ?petals|fnp'], ['IGP', 'igp(?: ?com)?|join ?ventures'], ['Archies', 'archies'], ['GiveIndia', 'give ?india'], ['Ketto', 'ketto\\w*'], ['Milaap', 'milaap\\w*'], ['ImpactGuru', 'impact ?guru'], ['CRY', 'child ?rights ?and ?you'],
      ['Akshaya Patra', 'akshaya ?patra'], ['ISKCON', 'iskcon\\w*'], ['Tirumala Tirupati', 'ttd|tirumala ?tirupati\\w*'], ['PM CARES', 'pm ?cares|pmnrf'], ['WWF', 'wwf ?india'], ['UNICEF', 'unicef'],
    ],
    Education: [
      ["BYJU'S", "byju'?s?"], ['Unacademy', 'unacademy\\w*'], ['Coursera', 'coursera\\w*'], ['Udemy', 'udemy\\w*'], ['Vedantu', 'vedantu\\w*'],
      ['Physics Wallah', 'physics ?wallah'], ['upGrad', 'upgrad\\w*'],
      ['Allen', 'allen ?(?:career|digital|inst)\\w*'], ['Aakash', 'aakash ?(?:edu|inst)\\w*'], ['Scaler', 'scaler|interviewbit'], ['Simplilearn', 'simplilearn'], ['Great Learning', 'great ?learning'], ['Duolingo', 'duolingo'], ['Cuemath', 'cuemath'], ['Kidzee', 'kidzee'], ['EuroKids', 'euro ?kids'],
    ],
    Insurance: [
      ['LIC', 'lic(?: ?(?:of ?india|premium))?|life ?insurance ?corp\\w*'], ['Star Health', 'star ?health\\w*'], ['Niva Bupa', 'niva ?bupa'], ['ACKO', 'acko\\w*'],
      ['New India Assurance', 'new ?india ?assurance'], ['United India', 'united ?india ?ins\\w*'], ['Oriental Insurance', 'oriental ?ins\\w*'], ['National Insurance', 'national ?ins\\w*'], ['Reliance General', 'reliance ?(?:general|nippon ?life ?ins\\w*)'], ['Chola MS', 'chola\\w* ?ms'],
      ['ManipalCigna', 'manipal ?cigna'], ['PNB MetLife', 'pnb ?met ?life|met ?life'], ['Canara HSBC Life', 'canara ?hsbc\\w*'], ['Kotak Life', 'kotak ?(?:mahindra ?)?life'], ['IndiaFirst Life', 'india ?first ?life'], ['PMJJBY', 'pmjjby|pmsby|jeevan ?jyoti|suraksha ?bima'], ['Ditto', 'ditto ?ins\\w*'],
      ['Digit Insurance', 'go ?digit|digit ?insurance'], ['Policybazaar', 'policy ?bazaar'], ['Care Health', 'care ?health'],
    ],
    // Wallets and payment gateways say nothing about what was bought.
    Other: [['Paytm', 'paytm|one ?97\\w*'], ['PhonePe', 'phone ?pe'], ['Razorpay', 'razorpay\\w*'], ['MobiKwik', 'mobikwik'], ['PayU', 'pay ?u(?: ?(?:money|payments?|india))?'], ['Cashfree', 'cash ?free\\w*'], ['CCAvenue', 'cc ?avenue\\w*|infibeam'], ['Easebuzz', 'ease ?buzz\\w*']],
  },
];
const MERCHANTS = TABLE.flatMap((part) => Object.entries(part).flatMap(([category, list]) =>
  list.map(([name, pattern]) => ({ name, match: word(pattern), category: category as Category }))));
const BY_NAME = new Map(MERCHANTS.map((m) => [m.name, m.category]));

// Most text names no merchant: one look says so, instead of one per merchant.
const ANY = word(MERCHANTS.map((m) => m.match.source).join('|'));

// Brands that are also people's names: a payee called "Zara Khan" is not a shop.
const ALSO_NAMES = ['Zara', 'Tanishq', 'Ola', 'Kuvera', 'Fortis', 'Amul'];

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

const kinds = (list: [Category, string][]) => list.map(([category, pattern]): [Category, RegExp] => [category, word(pattern)]);
/** Words in the name of a business. First match wins. They also decide that a payee is a business, whose name is kept:
 *  nothing here may be a word that people are called. */
const KEYWORDS = kinds([
  ['Insurance', 'insurance|assurance'],
  ['Investments', 'securities|broking|stock ?brok\\w+|asset ?management|mutual ?funds?'],
  ['Taxes', 'income ?tax|property ?tax|professional ?tax'],
  ['Fuel', 'petrol|diesel|petroleum|petro|fuels?|filling|service ?station|gas ?station|cng|(?:ev )?charging ?(?:station|point)'],
  ['Healthcare', 'medicals?|medicos?|medicines?|pharmac(?:y|ies|eutical\\w*)|pharma|chemists?|druggists?|hospitals?|clinics?|polyclinic|diagnostics?|pathology|dental|dentist|labs?|laborator(?:y|ies)|opticals?|opticians?|eye ?care|health ?care|nursing ?home|maternity|physiotherapy|ayurved\\w*|homeo\\w*|veterinary|pet ?clinic'],
  ['Personal care', 'salons?|saloon|spa|beauty|parlou?r(?! ?(?:ice|milk))|barbers?|hair ?(?:cut\\w*|dress\\w*|care|style\\w*)|unisex|cosmetics|gym|fitness|yoga|laundry|dry ?clean\\w*|tattoo'],
  ['Education', 'schools?|college|university|academy|institutes?|classes|coaching|tuitions?|tutorials?|education\\w*|vidyalaya\\w*|vidya ?mandir|books?|montessori'],
  ['Groceries', 'super ?markets?|hyper ?markets?|super ?bazaa?r|mini ?mart|grocer(?:y|ies|s)?|kirana\\w*|provisions?|general ?stores?|departmental ?stores?|vegetables?|veggies|fruits?|dairy|milk|(?:chicken|mutton|meat|fish|egg) ?(?:cent(?:re|er)|shop|stall|mart|market)|flour ?mill|organics?|daily ?needs'],
  ['Food', 'restaurants?|restro|hotels?|cafe|caffe|cafeteria|canteen|bakery|bakers|bakes|cakes?|confectioner\\w*|sweets|mithai|foods?|kitchens?|dhaba|biryani|tea|chai|juices?|lassi|caterers|catering|coffee|pizza|burgers?|momos?|shawarma|dosa|idli|udupi|darshini|bhojanalay\\w*|mess|tiffins?|chaat|snacks|namkeen|ice ?creams?|bar|bistro|grill|wines?|liquors?|brewery|eatery|refreshments?|beverages|paan'],
  ['Travel', 'travels|tours|tourism|cabs?|taxi|airlines?|airways|airport|parking|toll|railways?|transport|bus ?(?:service|stand|depot)|resorts?|lodge|homestay|garage|tyres?|car ?wash|auto(?:mobiles?| ?(?:parts|works|care|garage|spares))'],
  ['Entertainment', 'cinemas?|theatres?|multiplex|gaming|games|entertainments?|amusement|water ?park|bowling|turf'],
  ['Home', 'furnitures?|hardwares?|plywoods?|paints|sanitary\\w*|tiles|interiors?|furnishings?|home ?(?:decor|needs|appliances)|plumb(?:er|ers|ing)|electricians?|pest ?control|packers|housing ?society|co ?op\\w* ?(?:housing|hsg)\\w*|apartments?(?: ?owners?)?|residents? ?welfare'],
  ['Rent', 'rent|rentals?|realty|co ?living|hostels?|paying ?guest'],
  ['Loans', 'loans?|finance|finserv|fincorp|micro ?fin\\w*'],
  ['Bills', 'electricity|electric ?supply|vidyut|broadband|telecom|internet|cable|municipal\\w*|water|recharge|gas'],
  ['Gifts', 'gifts?|florists?|temple|mandir|devasthan\\w*|church|masjid|dargah|gurudwara|charit(?:y|able)|ngo'],
  ['Shopping', 'electronics|electricals?|computers?|mobiles?|textiles?|garments|readymades?|cloth\\w*|fashions?|tailors?|jewell?ers|jewell?ery|footwear|shoes|watches|bags|stationer(?:y|s)|marts?|stores?|bazaa?r|collections?|boutique|sarees?|silks|traders|shop|shoppe|mall|emporium|toys|sports|novelt(?:y|ies)'],
]);
/** What people write in a UPI note, where the same words mean more than in a name. Tried before KEYWORDS. */
const NOTES = kinds([
  ['Loans', 'emi'],
  ['Subscriptions', 'netflix|spotify|hotstar|youtube|subscriptions?'],
  ['Rent', 'rent|(?:pg|hostel|room) ?(?:fees?|rent|advance)'],
  ['Bills', '(?:electric\\w*|light|current|power|water|phone|mobile|gas) ?bills?|eb ?bill|wi ?fi|recharge|dth|(?:gas )?cylinder'],
  ['Home', 'maid|cook|househelp|house ?help|cleaning|plumber|electrician|carpenter|repairs?|society|maintenance|gardener|watchman'],
  ['Healthcare', 'doctor|tablets|blood ?test|check ?up|consultation|physio'],
  ['Personal care', 'hair ?cut|ironing|facial|massage'],
  ['Education', '(?:school|college|exam|course|tuition|class) ?fees?|course|exam'],
  ['Entertainment', 'movies?|concert|match ?tickets?|cricket|badminton|football|turf'],
  ['Gifts', 'gift\\w*|birthday|b ?day|wedding|shagun|donations?|donate|rakhi|daan'],
  ['Fuel', 'petrol|diesel|fuel|cng'],
  ['Travel', 'cab|taxi|auto(?! ?(?:pay|debit))|autorick\\w*|rick?shaw|uber|ola|rapido|bus|train|flights?|metro|trip|travel|fare|toll|parking'],
  ['Groceries', 'sabzi|sabji|doodh|ration|eggs|chicken|mutton|fish|curd|paneer|atta|rice'],
  ['Food', 'dinner|lunch|breakfast|brunch|meals?|snack|drinks?|beers?|swiggy|zomato|khana|nashta|maggi|samosa|vada ?pav|pani ?puri'],
  ['Shopping', 'shopping|clothes|shirts?|dress|jeans'],
  ['Taxes', 'tax'],
]);

const COMPANY = word('ltd|limited|pvt|private|llp|inc|corp|corporation|company|enterprises?|industries|technologies|solutions|services?|systems|agenc(?:y|ies)|trading|foundation|trust|society|motors|automobiles?|garage|salon|spa|parlou?r|laundry|logistics|couriers?|printers|studios?|cent(?:er|re)|corner|ventures|infotech|software|associates|bank');

/** What a name itself says it sells. */
export const kindOf = (text: string) => KEYWORDS.find(([, match]) => match.test(text))?.[0];
/** What the payer's own note says it was for. Never an investment: saysFund() knows when that is true. */
const noteKind = (note: string) => {
  const said = note.replace(/\b(?:from|via|using|through|by) .*$/i, ''); // "Payment from phone", "Paid via ..." are written by apps
  const kind = NOTES.find(([, match]) => match.test(said))?.[0] ?? kindOf(said);
  return kind === 'Investments' ? undefined : kind;
};
/** True when the words themselves say this is a business and not a person. */
export const isBusiness = (text: string) => COMPANY.test(text) || Boolean(kindOf(text));

/** They collect for others, so what was paid for is in the rest of the narration. */
export const GATEWAYS = ['Paytm', 'PhonePe', 'Razorpay', 'MobiKwik', 'BillDesk', 'PayU', 'Cashfree', 'CCAvenue', 'Easebuzz'];
export const AUTOMATIC = /\be?-?n?ach\b|\becs\b|mandate|\bauto ?pay\w*/i;
/** The narration of an automatic debit calls it a fund instalment. "MF" is also microfinance, hence the loan words.
 *  Only SEBI-registered brokers and funds are given "@valid..." UPI handles. */
export const saysFund = (text: string, automatic = AUTOMATIC.test(text)) => /@valid[a-z]/i.test(text)
  || (automatic && /\b(?:sip|mf|mutual ?funds?|elss)\b/i.test(text) && !/\b(?:loans?|emi|micro ?fin\w*|insurance|premium|charges?|chrgs?)\b/i.test(text));

// Names redact.ts gives to things that are not a merchant.
export const CARD_PAYMENT = 'Credit card payment';
const LABELS: Record<string, Category> = {
  'ATM withdrawal': 'Cash', 'Cash deposit': 'Transfers', 'Own account transfer': 'Transfers', Salary: 'Income', Interest: 'Income',
  Dividend: 'Income', Cashback: 'Income', 'Fixed deposit': 'Investments', 'Loan EMI': 'Loans', 'Bank charges': 'Charges', 'Tax deducted': 'Taxes',
};
/** One name for many unrelated payments, so a learned rule must never be attached to these. */
export const GENERIC = ['Transfer to person', 'Transfer from person', 'Shop payment', 'Bank payment', 'Bank credit', 'Card purchase', 'Automatic payment', 'Cheque'];

/**
 * Evidence, strongest first: the user's rule, an exact merchant, the kind of bank entry, the payer's note, a word in the
 * payee's name. With none of these it is 'People' for a person and 'Other' for the rest: a guess would look like knowledge.
 * @param payee key of the payee (classify.ts), which a rule can have when the name is shared by many
 */
export function categorize(merchant: string, narration: string, direction: ParsedTxn['direction'], rules: MerchantRules, { note = '', payee = '' } = {}): Category {
  const generic = GENERIC.includes(merchant);
  const credit = direction === 'credit';
  const byBank = /\b(?:neft|rtgs|imps|n?ach)\b/i.test(narration.slice(0, 30));
  if (credit && /\b(?:salary|payroll)\b/i.test(narration)) return 'Income'; // even from a shop with a rule: that is about buying there
  const rule = generic ? payee : merchant;
  // Money arriving on a card is its bill being paid, whatever the payments out of the bank are called.
  if (Object.hasOwn(rules, rule) && !(credit && merchant === CARD_PAYMENT)) return rules[rule];

  const known = BY_NAME.get(merchant);
  // Loans paid out and insurance claims are not refunds of a bill, and a tax refund is not less spending this month.
  if (credit && byBank && (known === 'Bills' || known === 'Insurance' || known === 'Loans')) return 'Transfers';
  if (credit && known === 'Taxes') return 'Income';
  if (known && !GATEWAYS.includes(merchant)) return known;

  if (Object.hasOwn(LABELS, merchant)) return LABELS[merchant];
  // An unexplained credit must neither look like income nor cancel out real spending, unless it says it is a refund.
  if (credit && generic && merchant !== 'Shop payment' && !/^\W*(?:rev|refund|rvsl|crv)/i.test(narration)) return 'Transfers';
  if (credit && !generic && byBank) return 'Income';
  if (!credit && !generic && !known && !kindOf(merchant) && saysFund(narration)) return 'Investments';

  return noteKind(note) ?? (generic ? undefined : kindOf(merchant)) ?? known ?? (/ person$/.test(merchant) ? 'People' : 'Other');
}
