"""Writes tests/fixtures: wholly invented statements (made-up people, numbers that are obviously fake).
Needs: pip install reportlab pypdf.  Run: python scripts/make-fixtures.py"""
import csv, io, json
from pathlib import Path
from pypdf import PdfReader, PdfWriter
from reportlab.pdfbase.pdfmetrics import stringWidth
from reportlab.pdfgen.canvas import Canvas

OUT = Path(__file__).resolve().parent.parent / "tests" / "fixtures"
OUT.mkdir(parents=True, exist_ok=True)
W, H = 612, 792


def inr(paise):
    sign, paise = ("-" if paise < 0 else ""), abs(paise)
    s, rest = str(paise // 100)[-3:], str(paise // 100)[:-3]
    while rest:
        s, rest = rest[-2:] + "," + s, rest[:-2]
    return f"{sign}{s}.{paise % 100:02d}"


class Page:
    """Canvas with y measured from the top."""
    def __init__(self, name):
        self.c, self.y, self.path = Canvas(str(OUT / name), pagesize=(W, H), invariant=1), 0, name

    def text(self, x, s, align="l", size=8, dy=0):
        self.c.setFont("Helvetica", size)
        w = stringWidth(s, "Helvetica", size)
        self.c.drawString(x - (w if align == "r" else w / 2 if align == "c" else 0), H - self.y - dy, s)


def wrap(s, n):  # banks cut at a fixed width, in the middle of words
    return [s[i:i + n] for i in range(0, len(s), n)]


def expected(name, rows, **extra):
    (OUT / f"{name}.expected.json").write_text(json.dumps(
        {**extra, "rows": [[f"{d[4:]}-{d[2:4]}-{d[:2]}", p, k] for d, _, _, p, k in rows]}, indent=1))


# (ddmmyyyy, narration, reference, paise, debit|credit)
HDFC = [
    ("01042024", "UPI-SWIGGY-SWIGGYINSTAMART@ICICI-ICIC0000000-400000000001-PAYMENT FROM PHONE", "0000400000000001", 45650, "debit"),
    ("01042024", "UPI-RAVI TESTWALA-9000000001@YBL-SBIN0000000-400000000002-DINNER AT HOTEL", "0000400000000002", 120000, "debit"),
    ("02042024", "NEFT CR-CITI0000000-ACME WIDGETS PRIVATE LIMITED-ASHA EXAMPLE-SALARY APR-CITIN00000000001", "CITIN00000000001", 8500000, "credit"),
    ("03042024", "POS 400000XXXXXX0000 AMAZON PAY INDIA PRIVA POS DEBIT", "0000000000000001", 249900, "debit"),
    ("03042024", "ATW-400000XXXXXX0000-S1TEST01-MUMBAI", "0000000000000002", 500000, "debit"),
    # Two identical payments on one day, and a third on another day.
    ("04042024", "UPI-SHREE TEST MEDICAL STORES-PAYTMQR0000000@PAYTM-YESB0000000-400000000003-UPI", "0000400000000003", 10000, "debit"),
    ("04042024", "UPI-SHREE TEST MEDICAL STORES-PAYTMQR0000000@PAYTM-YESB0000000-400000000004-UPI", "0000400000000004", 10000, "debit"),
    ("05042024", "UPI-SHREE TEST MEDICAL STORES-PAYTMQR0000000@PAYTM-YESB0000000-400000000005-UPI", "0000400000000005", 10000, "debit"),
    ("06042024", "CC 000400000XXXXXX0000 AUTOPAY SI-TAD", "0000000000000003", 1523487, "debit"),
    ("07042024", "ACH D- INDIAN CLEARING CORP-0000000000AB", "0000000000000004", 500000, "debit"),
    ("08042024", "IMPS-400000000006-RAVI TESTWALA-HDFC-XXXXXXXXXX0000-RENT SHARE", "0000400000000006", 700000, "credit"),
    ("09042024", "UPI-AMAZON-AMAZON@APL-UTIB0000000-400000000007-REFUND", "0000400000000007", 49900, "credit"),
]
HDFC += [(f"{10 + i // 4:02d}042024", f"UPI-{who}-4000000000{10 + i}-UPI", f"00004000000000{10 + i}", 1005 + i * 1111, "debit") for i, who in enumerate([
    "ZOMATO LIMITED-ZOMATO-ORDER@PTYBL-YESB0000000", "UBER INDIA SYSTEMS PVT LTD-UBERRIDES@HDFCBANK-HDFC0000000",
    "MEENA SAMPLE KUMARI-MEENA.SAMPLE@OKAXIS-UTIB0000000", "BPCL TEST PUMP-Q00000000@YBL-YESB0000000",
    "AIRTEL-AIRTELPREDIRECT@YBL-YESB0000000", "TEST DARSHINI FOODS-GPAY-00000000000@OKBIZAXIS-UTIB0000000"] * 9)]
HDFC += [("30042024", "INTEREST PAID TILL 30-APR-2024", "000000000000000", 31200, "credit")]
OPENING = 1234567


def hdfc(name, rows, tamper=None):
    p = Page(name)
    bal, page = OPENING, 0

    def start():
        nonlocal page
        page += 1
        p.y = 30
        p.text(560, f"Page No .: {page}", "r")
        p.y = 60
        for left, right in [("MS ASHA EXAMPLE", "Account Branch : TEST NAGAR"), ("1 SAMPLE STREET", "Address : 1 INVENTED ROAD"),
                            ("TEST NAGAR", "Phone no. : 00000000"), ("MUMBAI 000000", "Cust ID : 00000000"),
                            ("", "Account No : 00000000001234 OTHER"), ("", "RTGS/NEFT IFSC : HDFC0000000 MICR : 000000000")]:
            p.text(34, left); p.text(340, right); p.y += 12
        p.text(34, "From : 01/04/2024     To : 30/04/2024"); p.y += 6
        p.text(300, "Statement of account", "c", 9, 6); p.y += 24
        for x, s in [(48, "Date"), (170, "Narration"), (321, "Chq./Ref.No."), (378, "Value Dt"), (434, "Withdrawal Amt."), (505, "Deposit Amt."), (578, "Closing Balance")]:
            p.text(x, s, "c", 7.5)
        p.y += 14

    def footer():
        p.y = 740
        p.text(34, "HDFC BANK LIMITED"); p.y += 10
        p.text(34, "*Closing balance includes funds earmarked for hold and uncleared funds", size=7); p.y += 9
        p.text(34, "Registered Office Address: Invented House, Example Marg, Mumbai 000000", size=7)
        p.c.showPage()

    start()
    for i, (d, narration, ref, paise, kind) in enumerate(rows):
        bal += paise if kind == "credit" else -paise
        lines = wrap(narration, 38)
        if p.y + 10 * len(lines) > 720:
            footer(); start()
        date = f"{d[:2]}/{d[2:4]}/{d[6:]}"
        p.text(34, date); p.text(70, lines[0]); p.text(286, ref); p.text(363, date)
        p.text(468 if kind == "debit" else 536, inr(paise + (100 if i == tamper else 0)), "r")
        p.text(606, inr(bal), "r")
        for extra in lines[1:]:
            p.y += 10
            p.text(70, extra)
        p.y += 12
    if p.y > 640:
        footer(); start()
    p.y += 16
    p.text(34, "STATEMENT SUMMARY :-"); p.y += 14
    dr = [r[3] for r in rows if r[4] == "debit"]; cr = [r[3] for r in rows if r[4] == "credit"]
    cells = [(70, "Opening Balance", inr(OPENING)), (170, "Dr Count", str(len(dr))), (240, "Cr Count", str(len(cr))),
             (330, "Debits", inr(sum(dr))), (430, "Credits", inr(sum(cr))), (540, "Closing Bal", inr(bal))]
    for x, head, _ in cells: p.text(x, head, "c")
    p.y += 12
    for x, _, v in cells: p.text(x, v, "c")
    p.y += 16
    p.text(34, "Generated On: 01-May-2024 10:00:00    Generated By: 00000000"); p.y += 10
    p.text(34, "This is a computer generated statement and does not require signature.")
    footer(); p.c.save()
    return bal


closing = hdfc("hdfc.pdf", HDFC)
expected("hdfc", HDFC, opening=OPENING, closing=closing)
hdfc("hdfc-tampered.pdf", HDFC, tamper=20)  # one amount is 1 rupee off; its balance is not
writer = PdfWriter(clone_from=PdfReader(OUT / "hdfc.pdf"))
writer.encrypt("TEST1234", algorithm="RC4-128")
writer.write(OUT / "hdfc-locked.pdf")

# HDFC's delimited download: padded cells, 0.00 for empty, commas in narrations left unquoted, no opening balance.
bal, out = OPENING, ["", "  Date     ,Narration                 ,Value Dat,Debit Amount       ,Credit Amount      ,Chq/Ref Number   ,Closing Balance"]
for i, (d, narration, ref, paise, kind) in enumerate(HDFC):
    bal += paise if kind == "credit" else -paise
    date, amount = f"{d[:2]}/{d[2:4]}/{d[6:]}", f"{paise / 100:.2f}"
    narration = narration.replace("-UPI", ", UPI") if i % 5 == 0 else narration
    out.append(f"  {date}  ,{narration}   , {date} ,{amount if kind == 'debit' else '0.00':>12} ,{amount if kind == 'credit' else '0.00':>12} ,{ref} ,{bal / 100:>14.2f} ")
(OUT / "hdfc.csv").write_text("\n".join(out) + "\n", newline="\n")

# ICICI: two-line headings, narration centred on its date, no opening balance, newest row first. PDF and CSV.
ICICI = [
    ("01052024", "UPI/400000000101/Payment from Ravi/ravi.test@okaxis/State Bank Of India/ICI00000000000000000000000000000001", "", 25000, "debit"),
    ("01052024", "UPI/ZEPTO MARKETPLACE/zepto@icici/groceries/ICICI Bank/400000000102/ICI00000000000000000000000000000002", "", 61250, "debit"),
    ("02052024", "MMT/IMPS/400000000103/Hotel bill/RAVI TESTW/HDFC0000000", "", 150000, "credit"),
    ("03052024", "BIL/ONL/000000000001/TATA POWER/0000000000", "", 184300, "debit"),
    ("05052024", "ATM/S1TEST01/CASH WDL/05-05-24", "", 200000, "debit"),
    ("06052024", "VPS/APOLLO PHARMACY/202405060000/400000000104/MUMBAI", "", 73025, "debit"),
    ("09052024", "NEFT-CITIN00000000002-ACME WIDGETS PRIVATE LIMITED-SALARY", "", 5000000, "credit"),
]
p, bal = Page("icici.pdf"), 1000000
p.y = 40; p.text(34, "DETAILED STATEMENT", size=10); p.y += 20
p.text(34, "Mr. TESTER SAMPLE"); p.text(330, "ICICI Bank Limited, Test Branch"); p.y += 12
p.text(34, "Account Number : 000000005678"); p.y += 12
p.text(34, "Statement of transactions for the period 01/05/2024 to 31/05/2024"); p.y += 24
heads = [(40, "S No.", ""), (80, "Value Date", ""), (135, "Transaction", "Date"), (190, "Cheque", "Number"), (290, "Transaction Remarks", ""),
         (415, "Withdrawal", "Amount (INR )"), (485, "Deposit", "Amount (INR )"), (555, "Balance", "(INR )")]
for x, a, b in heads:
    p.text(x, a, "c", 7.5); p.text(x, b, "c", 7.5, 9)
p.y += 26
running = []
for r in ICICI:
    bal += r[3] if r[4] == "credit" else -r[3]
    running.append(bal)
for n, (r, b) in enumerate(reversed(list(zip(ICICI, running)))):
    lines = wrap(r[1], 32)
    top, mid = p.y, (len(lines) - 1) / 2 * 9
    for i, s in enumerate(lines): p.text(222, s, dy=i * 9)
    date = f"{r[0][:2]}/{r[0][2:4]}/{r[0][4:]}"
    p.text(40, str(n + 1), "c", dy=mid); p.text(80, date, "c", dy=mid); p.text(135, date, "c", dy=mid); p.text(190, "-", "c", dy=mid)
    p.text(435 if r[4] == "debit" else 505, inr(r[3]), "r", dy=mid); p.text(578, inr(b), "r", dy=mid)
    p.y = top + 9 * (len(lines) - 1) + 19
p.y += 20; p.text(34, "Legends : VPS - Visa purchase, MMT - Mobile transfer, 1.00 per SMS where applicable")
p.c.save()
expected("icici", ICICI)
buf = io.StringIO()
buf.write("\ufeff")
w = csv.writer(buf, lineterminator="\r\n")
w.writerows([["DETAILED STATEMENT"], [], ["Account Number", "000000005678 ( INR )  - TESTER SAMPLE"], ["ICICI Bank"], [],
             ["S No.", "Value Date", "Transaction Date", "Cheque Number", "Transaction Remarks", "Withdrawal Amount (INR )", "Deposit Amount (INR )", "Balance (INR )"]])
for n, (r, b) in enumerate(reversed(list(zip(ICICI, running)))):
    date = f"{r[0][:2]}/{r[0][2:4]}/{r[0][4:]}"
    w.writerow([n + 1, date, date, "-", r[1].replace("/groceries/", '/"milk", eggs\nand bread/'), inr(r[3]) if r[4] == "debit" else "0.0", inr(r[3]) if r[4] == "credit" else "0.0", inr(b)])
w.writerows([[], ["Legends Used in Account Statement"], ["1", "VPS - Visa purchase"]])
(OUT / "icici.csv").write_bytes(buf.getvalue().encode("utf-8"))

# HDFC credit card, older and newer look.
CARD = [
    ("05062024", "SWIGGY BANGALORE IND", "", 64500, "debit"), ("07062024", "AIR INDIA LTD GURGAON", "", 1250000, "debit"),
    ("09062024", "NETBANKING TRANSFER (Ref# 00000000000000000000001)", "", 1500050, "credit"), ("11062024", "AMAZON RETAIL MUMBAI", "", 99900, "credit"),
    ("12062024", "THE INVENTED BOOKS CO PUNE IND", "", 45000, "debit"), ("20062024", "GST-VPS0000000000000-RATE 18.0 -00", "", 1800, "debit"),
]
debits, credits = sum(r[3] for r in CARD if r[4] == "debit"), sum(r[3] for r in CARD if r[4] == "credit")
for name, new in [("hdfc-card.pdf", False), ("hdfc-card-new.pdf", True)]:
    p = Page(name)
    p.y = 40; p.text(34, "HDFC Bank Credit Cards"); p.y += 14
    p.text(34, "Name : ASHA EXAMPLE"); p.text(330, "Credit Card No: 4000 00XX XXXX 4321"); p.y += 30
    heads = ["Opening Balance", "Payment/ Credits", "Purchase/ Debits", "Finance Charges", "Total Dues"]
    values = [1500050, credits, debits, 0, 1500050 + debits - credits]
    for i, (a, v) in enumerate(zip(heads, values)):
        p.text(90 + 100 * i, a, "c"); p.text(90 + 100 * i, ("C" if new else "") + inr(v), "c", dy=12)
    p.y += 50
    p.text(34, "Domestic Transactions"); p.y += 14
    for x, s in ([(34, "DATE & TIME"), (130, "TRANSACTION DESCRIPTION"), (380, "REWARDS"), (480, "AMOUNT"), (560, "PI")] if new else
                 [(34, "Date"), (130, "Transaction Description"), (380, "Feature Reward Points"), (480, "Amount (in Rs.)")]): p.text(x, s)
    p.y += 14; p.text(130, "ASHA EXAMPLE"); p.y += 14
    for i, r in enumerate(CARD):
        date = f"{r[0][:2]}/{r[0][2:4]}/{r[0][4:]}"
        p.text(34, f"{date}| 10:{10 + i}" if new else f"{date} 10:{10 + i}:00"); p.text(130, r[1])
        if r[4] == "debit": p.text(400, "+ 12" if new else "12", "r")
        if new:
            p.text(480, ("+ " if r[4] == "credit" else "") + "C " + inr(r[3])); p.text(560, "l")
        else:
            p.text(540, inr(r[3]), "r")
            if r[4] == "credit": p.text(543, "Cr")
        p.y += 14
    p.c.save()
expected("hdfc-card", CARD)
print(*sorted(f.name for f in OUT.iterdir()))
