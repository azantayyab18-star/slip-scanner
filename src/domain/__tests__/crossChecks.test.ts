import { parseReceiptText } from '../parser/parseReceipt';
import { validateReceipt } from '../validate';
import type { ValidatableReceipt } from '../validate';

const opts = { defaultCurrency: 'EUR', region: 'IE' as const, today: '2026-12-14' };
const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

const base: ValidatableReceipt = {
  merchant: 'Shop',
  date: '2026-12-14',
  currency: 'EUR',
  subtotal: null,
  discount: null,
  vat: null,
  total: 1000,
  vatStatus: 'not_identified',
  vatLines: [],
};

describe('amount cross-checks', () => {
  test('payments minus change must equal the total', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'Item 10.00', 'TOTAL 10.00', 'CASH 20.00', 'CHANGE 5.00'],
      opts,
    );

    expect(d.total).toBe(1000);
    expect(d.notes.join(' ')).toMatch(/payments.*do not add up/i);
    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).toContain('payment_mismatch');
  });

  test('payments minus change matches the total without a warning', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'Item 10.00', 'TOTAL 10.00', 'CASH 20.00', 'CHANGE 10.00'],
      opts,
    );

    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).not.toContain('payment_mismatch');
  });

  test('VAT gross total that does not cover the sale is flagged', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'Item 10.00', 'TOTAL 10.00', 'VAT 23.00% Net 1.00 VAT 0.23 Gross 1.23', 'CARD 10.00'],
      opts,
    );

    expect(d.notes.join(' ')).toMatch(/VAT breakdown does not cover/i);
    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).toContain('vat_gross_mismatch');
  });

  test('net + VAT must equal gross on every VAT line', () => {
    const issues = validateReceipt(
      {
        ...base,
        vat: 20,
        vatStatus: 'printed',
        vatLines: [{ code: null, rateBp: 2300, net: 100, vat: 20, gross: 150, source: 'printed' }],
      },
      { region: 'IE', today: opts.today },
    );

    expect(codes(issues)).toContain('vat_line_sum');
  });
});
