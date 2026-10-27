import { parseReceiptText } from '../parser/parseReceipt';
import { validateReceipt } from '../validate';
import { FIXTURES } from './fixtures';

const opts = { defaultCurrency: 'EUR', region: 'IE' as const, today: '2026-10-24' };
const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

describe('parseReceiptText', () => {
  test('multi-rate printed VAT table', () => {
    const d = parseReceiptText(FIXTURES.multiRateTable, opts);
    expect(d.merchant).toBe('Freshway Market');
    expect(d.date).toBe('2026-03-14');
    expect(d.total).toBe(1653);
    expect(d.subtotal).toBe(1653);
    expect(d.vat).toBe(250);
    expect(d.vatStatus).toBe('printed');
    expect(d.vatTreatment).toBe('mixed');
    expect(d.vatLines).toEqual([
      { code: 'A', rateBp: 2300, net: 963, vat: 221, gross: 1184, source: 'printed' },
      { code: 'B', rateBp: 1350, net: 211, vat: 29, gross: 240, source: 'printed' },
      { code: 'C', rateBp: 0, net: 229, vat: 0, gross: 229, source: 'printed' },
    ]);
    expect(d.items.map((i) => [i.description, i.amount, i.vatCode])).toEqual([
      ['MILK 2L', 229, 'C'],
      ['BREAD WHOLEMEAL', 240, 'B'],
      ['WINE RED', 999, 'A'],
      ['CRISPS', 185, 'A'],
    ]);
    expect(d.items[1]).toMatchObject({ quantity: 2, unitPrice: 120 });
    expect(d.confidence.total).toBe('high');
    expect(d.confidence.vat).toBe('high');
    const issues = validateReceipt({ ...d }, { region: 'IE', today: opts.today });
    expect(issues.filter((i) => i.severity !== 'info')).toEqual([]);
  });

  test('single printed VAT line', () => {
    const d = parseReceiptText(FIXTURES.singleVatLine, opts);
    expect(d.date).toBe('2026-03-21');
    expect(d.total).toBe(670);
    expect(d.vat).toBe(80);
    expect(d.vatStatus).toBe('printed');
    expect(d.currency).toBe('EUR');
    expect(d.currencyDetected).toBe(true);
    expect(d.items).toHaveLength(2);
  });

  test('missing VAT is never reported as zero', () => {
    const d = parseReceiptText(FIXTURES.missingVat, opts);
    expect(d.total).toBe(1175);
    expect(d.vat).toBeNull();
    expect(d.vatStatus).toBe('not_identified');
    expect(d.vatTreatment).toBe('unknown');
    expect(d.currencyDetected).toBe(false);
    expect(d.items.map((i) => i.amount)).toEqual([450, 725]);
    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).toContain('vat_unknown');
  });

  test('inconsistent totals produce warnings', () => {
    const d = parseReceiptText(FIXTURES.inconsistent, opts);
    expect(d.total).toBe(600);
    expect(d.subtotal).toBe(500);
    expect(d.vat).toBe(112);
    const c = codes(validateReceipt(d, { region: 'IE', today: opts.today }));
    expect(c).toContain('subtotal_mismatch');
    // Items match the subtotal; only the subtotal/total gap is flagged.
    expect(c).not.toContain('items_mismatch');
    const noSub = validateReceipt({ ...d, subtotal: null }, { region: 'IE', today: opts.today });
    expect(codes(noSub)).toContain('items_mismatch');
  });

  test('VAT calculated from printed rates and gross amounts', () => {
    const d = parseReceiptText(FIXTURES.grossOnlyRates, opts);
    expect(d.total).toBe(1791);
    expect(d.vatStatus).toBe('calculated');
    expect(d.vat).toBe(92);
    expect(d.vatLines).toEqual([
      { code: null, rateBp: 0, net: 1299, vat: 0, gross: 1299, source: 'calculated' },
      { code: null, rateBp: 2300, net: 400, vat: 92, gross: 492, source: 'calculated' },
    ]);
    expect(d.vatTreatment).toBe('mixed');
  });

  test('exempt sale', () => {
    const d = parseReceiptText(FIXTURES.exempt, opts);
    expect(d.vat).toBe(0);
    expect(d.vatStatus).toBe('printed');
    expect(d.vatTreatment).toBe('exempt');
  });

  test('VAT calculated per item code (rates differ per item)', () => {
    const d = parseReceiptText(FIXTURES.itemCodesOnly, opts);
    expect(d.total).toBe(560);
    expect(d.vatStatus).toBe('calculated');
    expect(d.vat).toBe(65); // 3.50 at 23% gross = 0.6545; bread at 0%
    expect(d.vatLines.find((l) => l.code === 'C')?.vat).toBe(0);
  });

  test('zero-rated with printed zero VAT', () => {
    const d = parseReceiptText(FIXTURES.zeroRated, opts);
    expect(d.vat).toBe(0);
    expect(d.vatStatus).toBe('printed');
    expect(d.vatTreatment).toBe('zero_rated');
  });

  test('OCR noise, comma decimals, savings lines ignored', () => {
    const d = parseReceiptText(FIXTURES.ocrNoise, opts);
    expect(d.merchant).toBe('Tesco');
    expect(d.date).toBe('2026-06-07');
    expect(d.total).toBe(1050);
    expect(d.items).toEqual([{ description: 'Coffee beans', quantity: null, unitPrice: null, amount: 1050, vatCode: null }]);
  });

  test('falls back to card payment when no total line, with a note', () => {
    const d = parseReceiptText(FIXTURES.noTotalLine, opts);
    expect(d.total).toBe(270);
    expect(d.notes.join(' ')).toMatch(/card payment/);
  });

  test('future dates are rejected', () => {
    const d = parseReceiptText(FIXTURES.futureDate, opts);
    expect(d.date).toBeNull();
  });

  test('empty text yields no fabricated values', () => {
    const d = parseReceiptText('', opts);
    expect(d).toMatchObject({ merchant: null, date: null, total: null, vat: null, vatStatus: 'not_identified', items: [] });
  });
});
