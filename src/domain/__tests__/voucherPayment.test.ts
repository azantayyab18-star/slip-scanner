import { parseReceiptText } from '../parser/parseReceipt';

const parse = (totalRow: string[]) =>
  parseReceiptText(
    ['CENTRA', 'SULTANA SCONE €1.60', 'CROISSANT €1.60', ...totalRow, 'VAT ANALYSIS', 'Vat Rate Nett Vat', '2> 13.50% 2.82 0.38',
      'Paid by: RR DISCOUNT €0.90', 'Paid by: EFT €2.30', 'TOTAL EUR2.30'],
    { defaultCurrency: 'EUR', region: 'IE', today: '2026-12-13' },
  );

describe('Re-turn voucher used as payment', () => {
  it.each([[['Total: €3.20']], [['Total:']], [[] as string[]]])('keeps the purchase total (%j)', (rows) => {
    const d = parse(rows);
    expect(d.total).toBe(320);
    expect(d.discount).toBeNull();
  });
});
