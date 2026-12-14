/** Fictional receipts used for parser tests. Merchants and VAT numbers are invented. */
export const FIXTURES = {
  multiRateTable: `FRESHWAY MARKET
12 Main Street, Galway
VAT No IE1234567X
Date: 14/03/2026  Time: 18:42
MILK 2L            2.29 C
BREAD WHOLEMEAL    2.40 B
 2 @ 1.20
WINE RED           9.99 A
CRISPS             1.85 A
SUBTOTAL          16.53
TOTAL             16.53
VISA CONTACTLESS  16.53
VAT RATE   NET    VAT   GROSS
A 23.00%   9.63   2.21  11.84
B 13.50%   2.11   0.29   2.40
C 0.00%    2.29   0.00   2.29
TOTAL     14.03   2.50  16.53`,

  /** Catering receipt whose VAT table prints net and VAT but no rate column. */
  vatTableWithoutRates: `ARAMARK
GARDA HEADQUARTERS
11/12/2026 12:15
TOTAL 6.50
VAT ANALYSIS
NET VAT
2.60 0.60
3.03 0.27`,

  singleVatLine: `THE GREEN BEAN CAFE
Dublin 2
21-Mar-2026 09:15
Flat White         3.80
Croissant          2.90
Total EUR          6.70
Card               6.70
VAT @ 13.5%        0.80`,

  missingVat: `CORNER HARDWARE
05/04/2026
Screws pack        4.50
Paint brush        7.25
TOTAL             11.75
CASH              20.00
CHANGE             8.25`,

  inconsistent: `QUICKSHOP
10/04/2026
Apples      3.00
Bananas     2.00
SUBTOTAL    5.00
TOTAL       6.00
VAT 23%     1.12`,

  grossOnlyRates: `BOOKS & MORE
02/02/2026
Novel            12.99
Notebook          4.92
TOTAL            17.91
VAT SUMMARY
RATE      GROSS
0%        12.99
23%        4.92`,

  exempt: `DR MURPHY DENTAL
18/01/2026
Consultation   65.00
TOTAL          65.00
VAT EXEMPT`,

  itemCodesOnly: `MINI MART
01/05/2026
Bread       2.10 C
Soap        3.50 A
Total       5.60
A = 23%
C = 0%`,

  zeroRated: `GREENGROCER
03/05/2026
Potatoes     3.20
Carrots      1.10
TOTAL        4.30
VAT 0%  4.30  0.00`,

  ocrNoise: `tesco ireland
Date 2026-06-07
Coffee beans   1O,5O
Total to pay   1O,5O
TOTAL SAVINGS  2.00
Mastercard     10.50`,

  noTotalLine: `KIOSK 24
Water 1.50
Gum 1.20
VISA 2.70`,

  futureDate: `SHOP
01/01/2099
Thing 1.00
TOTAL 1.00`,
};

/** Real-world layout (Lidl Ireland, 2010): item codes, separate price column, VAT table without header. */
export const LIDL_ITEMS: [string, string][] = [
  ['Limes 3 Pack', '0.89 A'], ['Jumbo Fries', '0.69 A'], ['Wafer Salami', '2.19 A'], ['Choco Puffs', '1.29 A'],
  ['Sugar 1 kg', '0.85 A'], ['Pasta Sauce', '0.84 A'], ['Veg. Fat Spread', '0.85 A'], ['Olives', '0.99 A'],
  ['Premium Cola', '0.55 C'], ['Choc Chip', '0.49 B'], ['RaspCherryCakes', '1.29 B'], ['Dry Roasted Peanut', '1.45 C'],
  ['Toilet Tissue', '2.99 C'],
];
export const LIDL_HEADER = ['LIDL', 'Thomas Street', 'IE9513674T', '************************', 'Lidl - 10 Years in Ireland', '************************', 'EUR'];
export const LIDL_FOOTER: [string, string][] = [
  ['TOTAL', '15.36'], ['Cash', '15.36'], ['A 0.0% VAT', '8.59   0.00'], ['B 13.5% VAT', '1.78   0.21'], ['C 21.0% VAT', '4.99   0.87'],
];
export const LIDL_TAIL = ['0116 023353/02 23.10.10 17:02', 'REFUND WITHIN 28 DAYS, WITH RECEIPT', 'LIDL IRELAND GMBH'];
export const lidlText = () =>
  [...LIDL_HEADER, ...LIDL_ITEMS.map(([a, b]) => `${a}   ${b}`), '------------', ...LIDL_FOOTER.map(([a, b]) => `${a}   ${b}`), ...LIDL_TAIL].join('\n');

/** Real-world layout (Clover POS café, Dublin): street word in the shop name, leading quantities, rate column without "%". */
export const MCMAHONS = `McMahons of Botanic Avenue
212 Botanic Avenue
Glasnevin, D9, Dublin D09DT92
087 642 4956
Cashier: Triona
11-Oct-2026 5:10:08p.m.
Transaction 15163918
2   Cappuccino   €7.80
1   Loaf Cake   €4.20
1   Cookies (2)   €3.00
Total   €15.00
DEBIT CARD SALE   €15.00
MASTERCARD 2901
Retain this copy for statement validation
11-Oct-2026 5:10:24p.m.
€15.00 | Method: CONTACTLESS
DEBIT MASTERCARD XXXXXXXXXXXX2901
Reference ID: PDSJW60NCN858
Auth ID: VAKSWK
MID: *****2183
AID: A0000000041010
NO CARDHOLDER VERIFICATION
VAT
%   Net   Tax   Gross
9   13.76   1.24   15.00
Online: https://eu.clover.com/p
/PDSJW60NCN858
Clover ID: GR7PFFXETCBDP`;

export const DISCOUNTS = {
  lineDiscounts: `CORNER SHOP
12/10/2026
Milk   2.40
Bread   2.00
Multibuy Saving   -0.50
Coffee   6.00
Staff Discount 10%   -0.99
TOTAL   8.91`,

  printedTotalSavings: `TESCO
12/10/2026
Butter   3.49
Clubcard Price   -1.00
Cheese   4.00
Clubcard Price   -0.50
TOTAL   5.99
VISA   5.99
TOTAL SAVINGS   1.50`,

  subtotalThenDiscount: `GIFT SHOP
12/10/2026
Candle   20.00
Wrapping   5.00
SUBTOTAL   25.00
DISCOUNT 20%   5.00
TOTAL   20.00`,

  reducedItem: `SPAR
12/10/2026
Bread REDUCED   1.00
Gift Voucher   10.00
TOTAL   1.00`,
};

/** Exact ML Kit output for a crumpled Lidl Plus receipt (Shackleton, 2022), as recognised on device. */
export const LIDL_PLUS_OCR = `LiDI.
Shackleton IE9513674T
EUR
Porri dge Oats1.5kg 0.99 A
Lidl Plus Coupon -0.99
Battered Chi cken Bal 3.29 A
Lidl Pius Coupon -0.66
White Half Sliced Pa 0.75 A
Lidl Plus Coupon -0.19
Square Wheatern 0.65 A
Lidi Pl us Coupon -0.16
Summer Fruits & Barl 1.09 C
Chi ckpeas in Water 0.70 A
2 x 0.35
Spaghetti 0.50 A
Brown Oni ons 0.59 A
Simply Tot let Ti ssue 2.99 C
MSC Glazed Tuna Stea 1.99 A
Tomato Ketchup (Salt 0,67 A
Spare Ri bs mi ld 1.99 A
Light Mi lk 1% 2.10 A
2 x 1.05
Engli sh Mustard 0.45 A
Cayenne Pepper 0.65 A
Parsley 0.39 A
Broccoli 0.99 A
Baguette Rolls 6Pk 0.69 A
Pickled Gherkins 1.29 A
Fresh Cream 25Om1 1.29 A
Seafood Mix 2.69 A
Cooked Irish Ham 2.59 A
1.49 A
6 Eggs Omega 3
0.99 A
Penne 1.59 A
Ameri can Style Smoke
TOTAL 31.40
Debit Payment   31.40
TOTAL DISCOUNT   2.00
A 0.0% VAT 27.32 0.00
C 23.0% VAT 4.08 0.76
TRN-ID: IE025001434263250221
***CUSTOMER COPY ***
Date: 07/09/22 Time: 13:32:22
MID: ***59545 TID: ****9730
TRNS NO; IE025001434263250221
**********%*5527
A0000000031010
Contactl ess SALE
Verified by Cardhol der Devi ce
APPROVED AUTH CODE 413911
PLEASE RETAIN RECEIPT
PLEASE DEBIT ACCOUNT WITH TOTAL. SHOWN
EUR saved   e31.40
2.00 with Lid1 Plus
0888025043426301070922
0250 434263/01 07.09.22 13:30
Price of electrical items includes a
contributi on to recycling costs
Win one of five €50 Lidl vouchers
Enter:www.1id1.ie/feedback`;
