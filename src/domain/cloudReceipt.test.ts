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
    vatLines: [{ code: 'A', rateBp: 2300, net: 1000, vat: 187, gross: 1187, source: 'printed' }],
    rawText: 'private OCR data',
    source: 'ocr',
    imageUri: 'file:///private/receipt.jpg',
    voucherImageUri: 'file:///private/voucher.jpg',
    note: 'Business expense',
    createdAt: '2026-03-14T10:00:00.000Z',
    updatedAt: '2026-03-14T10:00:00.000Z',
  };

  const payload = toCloudReceiptPayload(receipt);

  expect(payload).not.toHaveProperty('imageUri');
  expect(payload).not.toHaveProperty('voucherImageUri');
  expect(payload).not.toHaveProperty('rawText');
  expect(payload).not.toHaveProperty('items');
  expect(payload).toMatchObject({
    merchant: 'Freshway Market',
    total: 1187,
  });
});

test('cloud payload carries provenance only when it exists, keeping old payloads compatible', () => {
  const base: Receipt = {
    id: 'receipt-2',
    merchant: 'Shop',
    date: '2026-03-14',
    currency: 'EUR',
    subtotal: null,
    discount: null,
    vat: null,
    total: 1000,
    vatStatus: 'not_identified',
    vatTreatment: 'unknown',
    vatLines: [],
    rawText: '',
    source: 'manual',
    imageUri: null,
    note: null,
    createdAt: '2026-03-14T10:00:00.000Z',
    updatedAt: '2026-03-14T10:00:00.000Z',
  };

  expect(toCloudReceiptPayload(base)).not.toHaveProperty('sources');
  expect(toCloudReceiptPayload(base)).not.toHaveProperty('dateCandidates');

  const withProvenance: Receipt = {
    ...base,
    sources: {
      merchant: 'printed', date: 'printed', currency: 'unidentified',
      subtotal: 'unidentified', discount: 'unidentified', vat: 'unidentified', total: 'printed',
    },
    dateCandidates: ['2026-03-14', '2026-03-15'],
  };
  const payload = toCloudReceiptPayload(withProvenance);
  expect(payload.sources?.total).toBe('printed');
  expect(payload.dateCandidates).toEqual(['2026-03-14', '2026-03-15']);
});
