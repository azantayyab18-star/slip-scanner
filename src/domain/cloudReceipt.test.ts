import { toCloudReceiptPayload } from './cloudReceipt';
import type { Receipt } from './types';

test('cloud receipt payload excludes local photos and raw OCR text', () => {
  const receipt: Receipt = {
    id: 'receipt-1',
    merchant: 'Freshway Market',
    date: '2026-03-14',
    currency: 'EUR',
    subtotal: 1000,
    discount: null,
    vat: 187,
    total: 1187,
    vatStatus: 'printed',
    vatTreatment: 'standard',
    items: [{ description: 'Milk', quantity: 1, unitPrice: 1000, amount: 1000, vatCode: 'A' }],
    vatLines: [{ code: 'A', rateBp: 2300, net: 1000, vat: 187, gross: 1187, source: 'printed' }],
    rawText: 'private OCR data',
    source: 'ocr',
    imageUri: 'file:///private/receipt.jpg',
    note: 'Business expense',
    createdAt: '2026-03-14T10:00:00.000Z',
    updatedAt: '2026-03-14T10:00:00.000Z',
  };

  const payload = toCloudReceiptPayload(receipt);

  expect(payload).not.toHaveProperty('imageUri');
  expect(payload).not.toHaveProperty('rawText');
  expect(payload).toMatchObject({
    merchant: 'Freshway Market',
    total: 1187,
    items: [{ description: 'Milk' }],
  });
});
