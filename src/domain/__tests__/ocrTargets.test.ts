import { parseReceiptText } from '../parser/parseReceipt';
import { validateReceipt } from '../validate';

/**
 * Text-only targets from real receipts. No corner points or layout geometry are
 * asserted here: replace the text with raw ML Kit line exports when available.
 * The dev-only "Export last raw OCR lines" action in Settings produces that JSON.
 */

const opts = { defaultCurrency: 'EUR', region: 'IE' as const, today: '2026-12-14' };
const warnings = (d: ReturnType<typeof parseReceiptText>) =>
  validateReceipt(d, { region: 'IE', today: opts.today })
    .filter((i) => i.severity === 'warning')
    .map((i) => i.code);

describe('Centra North Circular Road', () => {
  test('voucher payment is included in the printed total, not treated as a discount', () => {
    const d = parseReceiptText(
      [
        'CENTRA',
        'SULTANA SCONE €1.60',
        'CROISSANT €1.60',
        'Total: €3.20',
        'VAT ANALYSIS',
        'Vat Rate Nett Vat',
        '2> 13.50% 2.82 0.38',
        'Paid by: RR DISCOUNT €0.90',
        'Paid by: EFT €2.30',
        'TOTAL EUR2.30',
      ],
      opts,
    );

    expect(d.total).toBe(320);
    expect(d.discount).toBeNull();
    expect(d.vat).toBe(38);
    expect(d.vatLines).toEqual([
      { code: null, rateBp: 1350, net: 282, vat: 38, gross: 320, source: 'printed' },
    ]);
    // This text fragment has no printed date, so only the amount checks are asserted.
    expect(warnings(d)).not.toContain('subtotal_mismatch');
    expect(warnings(d)).not.toContain('payment_mismatch');
    expect(warnings(d)).not.toContain('vat_lines_mismatch');
  });
});

describe('Centra Stoneybatter', () => {
  test('total, zero VAT, discount and date', () => {
    const d = parseReceiptText(
      [
        'CENTRA',
        'STONEYBATTER',
        '20/11/2026 14:32',
        'MILK 2L 2.29',
        'BREAD 2.40',
        'COFFEE 6.00',
        'YOGHURT 2.50',
        'FRUIT 3.30',
        'SUBTOTAL 15.99',
        'DISCOUNT 0.50',
        'TOTAL 15.49',
        'VAT 0.00',
        'Card 15.49',
      ],
      opts,
    );

    expect(d.merchant).toBe('Centra');
    expect(d.date).toBe('2026-11-20');
    expect(d.total).toBe(1549);
    expect(d.discount).toBe(50);
    expect(d.vat).toBe(0);
    expect(d.vatStatus).toBe('printed');
    expect(warnings(d)).toEqual([]);
  });
});

describe('Aldi', () => {
  test('subtotal plus printed deposit, printed VAT total and date', () => {
    const d = parseReceiptText(
      [
        'Aldi Stores (Irel and) Ltd',
        '336417 RICE CAKES 1 95 D',
        'Total: EUR19.55',
        'Sub-total (excl. deposits) 19.05',
        'Deposit Pald 0.50',
        'C 13.5% Net 5.40 Vat 0.73',
        'D 23.0% Neta8.89 Vat 2.05',
        '28.11.26',
      ],
      opts,
    );

    expect(d.merchant).toBe('Aldi');
    expect(d.date).toBe('2026-11-28');
    expect(d.total).toBe(1955);
    expect(d.subtotal).toBe(1905);
    expect(d.vat).toBe(278);
    expect(warnings(d)).not.toContain('subtotal_mismatch');
  });
});

describe('Day Today', () => {
  test('merchant, total and zero VAT', () => {
    const d = parseReceiptText(
      'Day, Today\nN.C.R Dublin\nOpen Price 0% VAT 4.50\nVAT Amount : FO.0O\nTotal: 4.50\nPaid By : Cards F4.50\nNo Change Due\n05/12/2026 18:54 001-01-45161\nSUDHEESH Items: 1',
      opts,
    );

    expect(d.merchant).toBe('Day Today');
    expect(d.date).toBe('2026-12-05');
    expect(d.total).toBe(450);
    expect(d.vat).toBe(0);
    expect(warnings(d)).toEqual([]);
  });
});

describe('Aramark', () => {
  test('total, two VAT rates, discount and date', () => {
    const d = parseReceiptText(
      [
        'ARAMARK',
        '11/12/2026 12:15',
        'SOUP 2.50',
        'SANDWICH 4.20',
        'DISCOUNT 0.20',
        'TOTAL 6.50',
        'VAT 23.00% 0.52',
        'VAT 9.00% 0.35',
        'TOTAL VAT 0.87',
        'CARD 6.50',
      ],
      opts,
    );

    expect(d.merchant).toBe('Aramark');
    expect(d.date).toBe('2026-12-11');
    expect(d.total).toBe(650);
    expect(d.discount).toBe(20);
    expect(d.vat).toBe(87);
    expect(d.vatLines.map((l) => l.rateBp)).toEqual([2300, 900]);
    expect(warnings(d)).toEqual([]);
  });

  test('VAT analysis with net/VAT only: rates, gross and subtotal are derived', () => {
    const d = parseReceiptText(
      [
        'ARAMARK',
        'GARDA HEADQUARTERS',
        '11/12/2026 12:15',
        'TOTAL 6.50',
        'VAT ANALYSIS',
        'NET VAT',
        '2.60 0.60',
        '3.03 0.27',
      ],
      opts,
    );

    expect(d.total).toBe(650);
    expect(d.vat).toBe(87);
    expect(d.subtotal).toBe(563);
    expect(d.vatLines.map((l) => l.rateBp)).toEqual([2300, 900]);
    expect(d.vatLines.map((l) => [l.net, l.vat, l.gross])).toEqual([
      [260, 60, 320],
      [303, 27, 330],
    ]);
    expect(d.vatStatus).toBe('calculated');
    expect(warnings(d)).toEqual([]);
  });
});
