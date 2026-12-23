import { applyVoucher } from '../parser/voucher';
import { mergeAiResult } from '../aiMerge';
import { validateReceipt } from '../validate';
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

test('Re-turn prices in neighbouring columns are not change or discounts', () => {
  const rows = ['CENTRA', 'Total €3.20', 'Re-turn', 'Paid by: RR DISCOUNT €0.90',
    'Paid by: EFT €2.30 3 x PET €0.75', 'NO CHANGE 1 x PET €0.15', 'Total €0.90', 'TOTAL EUR2.30'];
  const d = parseReceiptText(rows, { defaultCurrency: 'EUR', region: 'IE' });
  const { draft } = mergeAiResult(d, { discount: '0.90', total: '3.20' });
  expect(draft).toMatchObject({ total: 320, voucher: 90, discount: null });
  expect(validateReceipt(draft).map(i => i.code)).not.toContain('payment_mismatch');
});

test('a separate price reduction can equal the voucher tender', () => {
  const d = parse(['Discount -0.90', 'Total €3.20']);
  expect(d).toMatchObject({ total: 320, voucher: 90, discount: 90 });
});

test('a voucher total confirms a split payment when the RR line is unreadable', () => {
  const rows = ['CENTRA', 'TOTAL €3.20', 'Paid by: EFT €2.30', 'Re-turn', '1 x PET €0.15', 'Total €0.90'];
  const d = parseReceiptText(rows, { defaultCurrency: 'EUR', region: 'IE' });
  expect(d).toMatchObject({ total: 320, voucher: 90, discount: null });
  expect(validateReceipt(d).map(i => i.code)).not.toContain('payment_mismatch');
});

test('a payment gap by itself does not create a voucher', () => {
  const d = parseReceiptText(['SHOP', 'Item €0.90', 'TOTAL €3.20', 'Paid by: EFT €2.30'], { defaultCurrency: 'EUR', region: 'IE' });
  expect(d.voucher).toBeNull();
  expect(validateReceipt(d).map(i => i.code)).toContain('payment_mismatch');
});

test('a separate voucher cannot override a conflicting receipt tender', () => {
  const receipt = parse(['Total €3.20']);
  const result = applyVoucher(receipt, ['Total €7.00']);
  expect(result).toMatchObject({ total: 320, voucher: 90 });
  expect(result.notes.join(' ')).toMatch(/voucher differs/);
});

test('an unreadable voucher leaves payment review available', () => {
  const receipt = parseReceiptText(['SHOP', 'Total €3.20'], { defaultCurrency: 'EUR', region: 'IE' });
  const result = applyVoucher(receipt, ['1 x PET €0.15', '3 x PET €0.75']);
  expect(result).toMatchObject({ total: 320, voucher: null });
  expect(result.notes.join(' ')).toMatch(/Check the Voucher field/);
});
