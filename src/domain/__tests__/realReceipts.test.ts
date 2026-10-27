import { linesToRows, type OcrLine } from '../parser/layout';
import { parseReceiptText } from '../parser/parseReceipt';
import { validateReceipt } from '../validate';
import { DISCOUNTS, LIDL_FOOTER, LIDL_HEADER, LIDL_ITEMS, LIDL_TAIL, lidlText, LIDL_PLUS_OCR, MCMAHONS } from './fixtures';

const opts = { defaultCurrency: 'EUR', region: 'IE' as const, today: '2026-10-24' };

function expectLidl(rows: string | string[]) {
  const d = parseReceiptText(rows, opts);
  expect(d.merchant).toBe('Lidl');
  expect(d.date).toBe('2010-10-23');
  expect(d.total).toBe(1536);
  expect(d.items.map((i) => i.description)).toEqual(LIDL_ITEMS.map(([n]) => n));
  expect(d.items.reduce((s, i) => s + i.amount, 0)).toBe(1536);
  expect(d.items.map((i) => i.vatCode).join('')).toBe('AAAAAAAACBBCC');
  expect(d.vat).toBe(108);
  expect(d.vatStatus).toBe('printed');
  expect(d.vatTreatment).toBe('mixed');
  expect(d.vatLines.map((l) => [l.code, l.rateBp, l.net, l.vat, l.gross])).toEqual([
    ['A', 0, 859, 0, 859],
    ['B', 1350, 157, 21, 178],
    ['C', 2100, 412, 87, 499],
  ]);
  expect(d.confidence.total).toBe('high');
  expect(validateReceipt(d, { region: 'IE', today: opts.today }).filter((i) => i.severity !== 'info')).toEqual([]);
  return d;
}

/** Simulates ML Kit lines from a tilted photo: names and prices are separate lines, prices drift upwards. */
function tiltedOcr(slope: number): OcrLine[] {
  const lines: OcrLine[] = [];
  const add = (text: string, left: number, top: number, width: number, height: number) => {
    const dy = slope * (left - 200);
    const tl = { x: left, y: top + dy };
    const tr = { x: left + width, y: top + dy + slope * width };
    lines.push({ text, cornerPoints: [tl, tr, { x: tr.x, y: tr.y + height }, { x: tl.x, y: tl.y + height }] });
  };
  let y = 40;
  for (const h of LIDL_HEADER) { add(h, 260, y, 160, 16); y += 22; }
  for (const [name, price] of LIDL_ITEMS) { add(name, 200, y, name.length * 9, 16); add(price, 540, y, 60, 16); y += 20; }
  y += 10;
  for (const [label, amount] of LIDL_FOOTER) {
    const big = label === 'TOTAL' ? 30 : 16;
    add(label, 200, y, label.length * (big > 16 ? 18 : 9), big);
    add(amount, label.includes('%') ? 430 : 520, y, amount.length * 8, big);
    y += big + 8;
  }
  for (const t of LIDL_TAIL) { add(t, 200, y, 300, 16); y += 22; }
  return lines;
}

describe('real receipt: Lidl Ireland', () => {
  test('clean text', () => {
    expectLidl(lidlText());
  });

  test('tilted photo (price column drifts ~half a line per row width)', () => {
    expectLidl(linesToRows(tiltedOcr(-0.03)));
    expectLidl(linesToRows(tiltedOcr(0.03)));
  });

  test('names and prices returned as separate rows are paired back up', () => {
    const rows = [
      ...LIDL_HEADER,
      ...LIDL_ITEMS.map(([n]) => n),
      ...LIDL_ITEMS.map(([, p]) => p),
      '------------',
      ...LIDL_FOOTER.flatMap(([a, b]) => [a, b]),
      ...LIDL_TAIL,
    ];
    expectLidl(rows);
  });
});

describe('real receipt: McMahons café (Clover)', () => {
  test('merchant, leading quantities, bare rate column', () => {
    const d = parseReceiptText(MCMAHONS, opts);
    expect(d.merchant).toBe('McMahons of Botanic Avenue');
    expect(d.date).toBe('2026-10-11');
    expect(d.total).toBe(1500);
    expect(d.items).toEqual([
      { description: 'Cappuccino', quantity: 2, unitPrice: 390, amount: 780, vatCode: null },
      { description: 'Loaf Cake', quantity: 1, unitPrice: 420, amount: 420, vatCode: null },
      { description: 'Cookies (2)', quantity: 1, unitPrice: 300, amount: 300, vatCode: null },
    ]);
    expect(d.vat).toBe(124);
    expect(d.vatStatus).toBe('printed');
    expect(d.vatLines).toEqual([{ code: null, rateBp: 900, net: 1376, vat: 124, gross: 1500, source: 'printed' }]);
    expect(d.discount).toBeNull();
    expect(validateReceipt(d, { region: 'IE', today: opts.today }).filter((i) => i.severity !== 'info')).toEqual([]);
  });
});

describe('discounts', () => {
  const check = (text: string) => {
    const d = parseReceiptText(text, opts);
    return { d, issues: validateReceipt(d, { region: 'IE', today: opts.today }).filter((i) => i.severity !== 'info').map((i) => i.code) };
  };

  test('individual discount lines are summed and kept out of items', () => {
    const { d, issues } = check(DISCOUNTS.lineDiscounts);
    expect(d.discount).toBe(149);
    expect(d.items.map((i) => i.description)).toEqual(['Milk', 'Bread', 'Coffee']);
    expect(d.total).toBe(891);
    expect(d.vatLines).toEqual([]); // "10%" on the staff discount is not a VAT rate
    expect(issues).toEqual([]);
  });

  test('a printed savings total wins over summing lines', () => {
    const { d, issues } = check(DISCOUNTS.printedTotalSavings);
    expect(d.merchant).toBe('Tesco');
    expect(d.discount).toBe(150);
    expect(d.total).toBe(599);
    expect(d.items.map((i) => i.description)).toEqual(['Butter', 'Cheese']);
    expect(issues).toEqual([]);
  });

  test('discount after the subtotal reconciles subtotal − discount = total', () => {
    const { d, issues } = check(DISCOUNTS.subtotalThenDiscount);
    expect(d.discount).toBe(500);
    expect(d.subtotal).toBe(2500);
    expect(d.total).toBe(2000);
    expect(issues).toEqual([]);
  });

  test('"Reduced" items and voucher payments are not discounts', () => {
    const { d } = check(DISCOUNTS.reducedItem);
    expect(d.discount).toBeNull();
  });
});

describe('real receipt: Lidl Plus, crumpled (exact on-device OCR text)', () => {
  test('all items, coupons as discount, VAT table, no warnings', () => {
    const d = parseReceiptText(LIDL_PLUS_OCR, opts);
    expect(d.merchant).toBe('Lidl');
    expect(d.date).toBe('2022-09-07');
    expect(d.total).toBe(3140);
    expect(d.discount).toBe(200);
    expect(d.items).toHaveLength(25);
    expect(d.items.reduce((s, i) => s + i.amount, 0)).toBe(3340); // before the €2.00 of coupons
    const by = Object.fromEntries(d.items.map((i) => [i.description, i]));
    expect(by['6 Eggs Omega 3']).toMatchObject({ amount: 149, quantity: null });
    expect(by['Penne']).toMatchObject({ amount: 99 });
    expect(by['Ameri can Style Smoke']).toMatchObject({ amount: 159 });
    expect(by['Light Mi lk 1%']).toMatchObject({ amount: 210, quantity: 2, unitPrice: 105 });
    expect(by['Chi ckpeas in Water']).toMatchObject({ amount: 70, quantity: 2, unitPrice: 35 });
    expect(d.items.some((i) => /coupon/i.test(i.description))).toBe(false);
    expect(d.vat).toBe(76);
    expect(d.vatStatus).toBe('printed');
    expect(d.vatLines.map((l) => [l.code, l.rateBp, l.net, l.vat, l.gross])).toEqual([
      ['A', 0, 2732, 0, 2732],
      ['C', 2300, 332, 76, 408],
    ]);
    expect(d.notes).toEqual([]);
    expect(validateReceipt(d, { region: 'IE', today: opts.today }).filter((i) => i.severity !== 'info')).toEqual([]);
  });
});
