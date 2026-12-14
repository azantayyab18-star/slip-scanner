import { deriveDraftValues } from '../derive';
import { parseReceiptText } from '../parser/parseReceipt';
import { validateReceipt } from '../validate';

/**
 * Receipts in this suite deliberately contain no item names, quantities or item
 * prices. Every expected value must therefore come from receipt-level evidence:
 * a printed subtotal/total, a VAT table, a discount, a deposit or a payment line.
 */
const opts = { defaultCurrency: 'EUR', region: 'IE' as const, today: '2026-12-14' };
const codes = (issues: { code: string }[]) => issues.map((i) => i.code);

describe('receipt-level calculation without line items', () => {
  test('derives subtotal, VAT and total from a complete VAT table alone', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'VAT ANALYSIS', 'NET VAT GROSS', '10.00 2.30 12.30'],
      opts,
    );

    expect(d).not.toHaveProperty('items');
    expect(d.subtotal).toBe(1000);
    expect(d.vat).toBe(230);
    expect(d.total).toBe(1230);
    expect(d.sources).toMatchObject({
      subtotal: 'calculated',
      // Every line was printed, so the complete breakdown is printed evidence.
      vat: 'printed',
      total: 'calculated',
    });
  });

  test('handles several rates from the VAT table without reading any item', () => {
    const d = parseReceiptText(
      [
        'SHOP',
        '14/12/2026',
        'VAT ANALYSIS',
        'RATE NET VAT GROSS',
        '23.00% 10.00 2.30 12.30',
        '9.00% 5.00 0.45 5.45',
      ],
      opts,
    );

    expect(d.vatLines.map((l) => [l.rateBp, l.net, l.vat, l.gross])).toEqual([
      [2300, 1000, 230, 1230],
      [900, 500, 45, 545],
    ]);
    expect(d.subtotal).toBe(1500);
    expect(d.vat).toBe(275);
    expect(d.total).toBe(1775);
    expect(d.sources.subtotal).toBe('calculated');
    expect(d.sources.total).toBe('calculated');
  });

  test('a discount makes the tax basis ambiguous, so no total is invented', () => {
    const d = parseReceiptText(
      [
        'SHOP',
        '14/12/2026',
        'SUBTOTAL 12.30',
        'DISCOUNT 1.00',
        'VAT ANALYSIS',
        'NET VAT GROSS',
        '10.00 2.30 12.30',
      ],
      opts,
    );

    expect(d.subtotal).toBe(1230);
    expect(d.discount).toBe(100);
    expect(d.vat).toBe(230);
    expect(d.total).toBeNull();
    expect(d.sources.total).toBe('unidentified');
    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).toContain('total_missing');
  });

  test('a deposit makes the tax basis ambiguous, so no total is invented', () => {
    const d = parseReceiptText(
      [
        'SHOP',
        '14/12/2026',
        'SUBTOTAL 10.00',
        'DEPOSIT PAID 0.50',
        'VAT ANALYSIS',
        'NET VAT GROSS',
        '8.13 1.87 10.00',
      ],
      opts,
    );

    expect(d.subtotal).toBe(1000);
    expect(d.vat).toBe(187);
    expect(d.total).toBeNull();
    expect(d.sources.total).toBe('unidentified');
  });

  test('a reliable printed total is preserved when the VAT table disagrees', () => {
    const d = parseReceiptText(
      ['SHOP', '14/12/2026', 'TOTAL 12.50', 'VAT ANALYSIS', 'NET VAT GROSS', '10.00 2.30 12.30'],
      opts,
    );

    expect(d.total).toBe(1250);
    expect(d.sources.total).toBe('printed');
    // The table does not cover the printed total, so no subtotal is guessed from it.
    expect(d.subtotal).toBeNull();
    expect(codes(validateReceipt(d, { region: 'IE', today: opts.today }))).toContain('vat_gross_mismatch');
  });

  test('existing calculated values survive a second derivation unchanged', () => {
    const once = parseReceiptText(
      ['SHOP', '14/12/2026', 'VAT ANALYSIS', 'NET VAT GROSS', '10.00 2.30 12.30'],
      opts,
    );
    const twice = deriveDraftValues(once, { region: 'IE' });

    expect(twice.subtotal).toBe(1000);
    expect(twice.vat).toBe(230);
    expect(twice.total).toBe(1230);
    expect(twice.sources).toEqual(once.sources);
  });
});
