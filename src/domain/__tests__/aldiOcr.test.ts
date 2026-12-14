import { parseReceiptText } from '../parser/parseReceipt';
import { validateReceipt } from '../validate';

test('Aldi: restores a lost decimal and accepts the printed deposit', () => {
  const d = parseReceiptText(
    ['Aldi Stores (Irel and) Ltd', '336417 RICE CAKES 1 95 D', 'Total: EUR19.55', 'Sub-total (excl. deposits) 19.05',
      'Deposit Pald 0.50', 'C 13.5% Net 5.40 Vat 0.73', 'D 23.0% Neta8.89 Vat 2.05', '28.11.26'],
    { defaultCurrency: 'EUR', region: 'IE', today: '2026-12-13' },
  );
  expect(d.items.map((i) => i.amount)).toContain(195);
  expect(validateReceipt(d, { region: 'IE', today: '2026-12-13' } as never).map((i) => i.code)).not.toContain('subtotal_mismatch');
});
