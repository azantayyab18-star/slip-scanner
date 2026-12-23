import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { getReceipt, listReceipts } from '@/db/receipts';
import { scanReceiptDocument } from '@/services/documentScanner';
import { recognizeReceipt } from '@/services/ocr';
import { markOnboarded, testDb } from '@/test/ui';

jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('@/services/documentScanner', () => ({
  isDocumentScannerAvailable: () => true,
  scanReceiptDocument: jest.fn(),
}));

test('scan a voucher separately, preview both and save the purchase once', async () => {
  await markOnboarded();
  jest.mocked(scanReceiptDocument)
    .mockResolvedValueOnce(['file:///receipt.jpg'])
    .mockResolvedValueOnce(['file:///voucher.jpg']);
  const rows = ['CENTRA', '28/11/2026', 'SCONE 1.60', 'CROISSANT 1.60', 'Total: €3.20', 'Paid by: EFT €2.30'];
  jest.mocked(recognizeReceipt)
    .mockResolvedValueOnce({ rows, text: rows.join('\n') })
    .mockResolvedValueOnce({ rows: ['Re-turn', '1 x PET €0.15', '3 x PET €0.75', 'Total €0.90'], text: '' });
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(await screen.findByText('Scan receipt'));
  await screen.findByText('Do you have a voucher?');
  await fireEvent.press(screen.getByText('Yes, scan voucher'));
  const voucher = await screen.findByLabelText('Captured voucher photo');
  await fireEvent(screen.getByLabelText('Captured receipt photo'), 'display');
  await fireEvent.press(screen.getByText('Use both'));
  expect(recognizeReceipt).not.toHaveBeenCalled();
  await fireEvent(voucher, 'display');
  await fireEvent.press(screen.getByText('Use both'));
  expect(await screen.findByLabelText('Voucher')).toHaveDisplayValue('0.90');
  expect(screen.getByLabelText('Total paid')).toHaveDisplayValue('3.20');
  expect(screen.queryByText(/Payments and change/)).toBeNull();
  expect(screen.getByLabelText('Scanned voucher')).toBeOnTheScreen();
  expect(recognizeReceipt).toHaveBeenNthCalledWith(1, 'file:///receipt.jpg');
  expect(recognizeReceipt).toHaveBeenNthCalledWith(2, 'file:///voucher.jpg');
  await fireEvent.press(screen.getByText('Confirm & save'));
  await waitFor(async () => expect(await listReceipts(testDb())).toHaveLength(1));
  const [receipt] = await listReceipts(testDb());
  expect(await getReceipt(testDb(), receipt.id)).toMatchObject({
    total: 320, voucher: 90, discount: null, imageUri: 'file:///receipt.jpg', voucherImageUri: 'file:///voucher.jpg',
  });
});
