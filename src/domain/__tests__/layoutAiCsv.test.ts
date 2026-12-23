import { mergeAiResult } from '../aiMerge';
import { receiptsToCsv } from '../csv';
import { linesToRows } from '../parser/layout';
import { parseReceiptText } from '../parser/parseReceipt';

const opts = { defaultCurrency: 'EUR', region: 'IE' as const, today: '2026-10-24' };

describe('linesToRows', () => {
  test('joins column fragments on the same visual row', () => {
    const rows = linesToRows([
      { text: '2.29', frame: { left: 300, top: 101, width: 40, height: 20 } },
      { text: 'MILK', frame: { left: 10, top: 100, width: 60, height: 20 } },
      { text: 'TOTAL', frame: { left: 10, top: 140, width: 60, height: 22 } },
      { text: '2.29', frame: { left: 300, top: 143, width: 40, height: 20 } },
      { text: 'SHOP', frame: { left: 10, top: 40, width: 80, height: 30 } },
    ]);
    expect(rows).toEqual(['SHOP', 'MILK   2.29', 'TOTAL   2.29']);
  });

  test('end-to-end: column fragments parse into a total', () => {
    const rows = linesToRows([
      { text: 'Bread', frame: { left: 10, top: 100, width: 60, height: 20 } },
      { text: '2.10', frame: { left: 300, top: 100, width: 40, height: 20 } },
      { text: 'Total', frame: { left: 10, top: 130, width: 60, height: 20 } },
      { text: '2.10', frame: { left: 300, top: 131, width: 40, height: 20 } },
    ]);
    const d = parseReceiptText(rows, opts);
    expect(d.total).toBe(210);
  });
});

describe('mergeAiResult', () => {
  const base = parseReceiptText('SOME SHOP\nThing   4.00\nTOTAL   4.00\nV.A.T. incl   0.75', opts);

  test('accepts only amounts printed on the receipt', () => {
    const empty = parseReceiptText('SOME SHOP\nThing   4.00\nAmount   4.00\nTx   0.75', opts);
    expect(empty.total).toBeNull();
    const { draft, accepted, rejected } = mergeAiResult(empty, { total: '4.00', vat: '0.99', merchant: 'Some Shop' });
    expect(draft.total).toBe(400);
    expect(draft.vat).toBeNull(); // 0.99 does not appear on the receipt
    expect(accepted).toContain('total');
    expect(rejected).toContain('vat');
    expect(draft.source).toBe('ocr_ai');
  });

  test('does not override values found by ordinary parsing', () => {
    const { draft } = mergeAiResult(base, { total: '0.75' });
    expect(draft.total).toBe(400);
  });

  test('rejects merchant names not visible in the text', () => {
    const noName = parseReceiptText('12345\nTOTAL 4.00', opts);
    const { draft, rejected } = mergeAiResult(noName, { merchant: 'Imaginary Store' });
    expect(draft.merchant).toBeNull();
    expect(rejected).toContain('merchant');
  });
});

describe('receiptsToCsv', () => {
  test('exports unknown VAT as blank and escapes cells', () => {
    const csv = receiptsToCsv([
      { date: '2026-01-02', createdAt: '2026-01-02T00:00:00Z', merchant: 'A, "B"', currency: 'EUR', subtotal: null, discount: null, vat: null, total: 1050, vatStatus: 'not_identified', note: '=HYPERLINK()' },
      { date: null, createdAt: '2026-01-03T09:00:00Z', merchant: 'Shop', currency: 'EUR', subtotal: 1000, discount: 50, vat: 230, total: 1230, vatStatus: 'printed', note: null },
    ]);
    expect(csv.split('\r\n')).toEqual([
      'date,merchant,currency,subtotal,discount,vat,total,vat_status,note',
      `2026-01-02,"A, ""B""",EUR,,,,10.50,not_identified,'=HYPERLINK()`,
      '2026-01-03,Shop,EUR,10.00,0.50,2.30,12.30,printed,',
      '',
    ]);
  });
});

test.each([true, false])('keeps adjacent Re-turn and purchase rows separate (voucher left %s)', voucherLeft => {
  const column = (left: number, texts: string[]) => texts.map((text, index) => ({
    text, frame: { left, top: 30 * index, width: 170, height: 18 },
  }));
  const rows = linesToRows([
    ...column(voucherLeft ? 220 : 0, ['CENTRA', 'TOTAL €3.20', 'Paid by: EFT €2.30', 'NO CHANGE']),
    ...column(voucherLeft ? 0 : 220, ['Re-turn', '1 x PET €0.15', '3 x PET €0.75', 'Total €0.90']),
  ]);
  expect(rows[2]).toBe('Paid by: EFT €2.30');
  expect(parseReceiptText(rows, opts)).toMatchObject({ total: 320, voucher: 90, discount: null });
});
