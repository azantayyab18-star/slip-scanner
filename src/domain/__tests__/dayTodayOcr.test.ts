import { parseReceiptText } from '../parser/parseReceipt';

test('Day Today: real OCR text gives merchant, total and zero VAT', () => {
  const d = parseReceiptText(
    'Day, Today\nN.C.R Dublin\nOpen Price 0% VAT 4.50\nVAT Amount : FO.0O\nTotal: 4.50\nPaid By : Cards F4.50\nNo Change Due\n05/12/2026 18:54 001-01-45161\nSUDHEESH Items: 1',
    { defaultCurrency: 'EUR', region: 'IE', today: '2026-12-14' },
  );
  expect(d.merchant).toBe('Day Today');
  expect(d.total).toBe(450);
  expect(d.vat).toBe(0);
  expect(d.vatStatus).not.toBe('not_identified');
});
