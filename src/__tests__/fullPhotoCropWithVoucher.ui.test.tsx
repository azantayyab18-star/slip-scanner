import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { FIXTURES } from '@/domain/__tests__/fixtures';
import { recognizeReceipt } from '@/services/ocr';
import { prepareReceiptPhoto, saveReceiptCrop } from '@/services/receiptCrop';
import { scanReceiptDocument } from '@/services/documentScanner';
import { markOnboarded } from '@/test/ui';

jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('@/services/documentScanner', () => ({
  isDocumentScannerAvailable: () => true,
  scanReceiptDocument: jest.fn(),
}));
jest.mock('@/services/receiptCrop', () => ({
  prepareReceiptPhoto: jest.fn(),
  saveReceiptCrop: jest.fn(),
}));

async function showPhoto() {
  await fireEvent(await screen.findByLabelText('Captured receipt photo'), 'display');
}
async function selectFirstReceipt() {
  await fireEvent.press(screen.getByRole('button', { name: 'Crop receipt' }));
  await fireEvent(screen.getByTestId('receipt-crop-stage'), 'layout', { nativeEvent: { layout: { width: 360, height: 520 } } });
  await fireEvent(await screen.findByLabelText('Receipt photo to crop'), 'load', { nativeEvent: {} });
  const corner = screen.getByLabelText('Bottom right crop corner');
  await fireEvent(corner, 'responderGrant', { nativeEvent: { pageX: 338, pageY: 380 } });
  await fireEvent(corner, 'responderMove', { nativeEvent: { pageX: 258, pageY: 380, touches: [{}] } });
  await fireEvent(corner, 'responderRelease');
}

beforeEach(async () => {
  await markOnboarded();
  jest.mocked(prepareReceiptPhoto).mockResolvedValue({ uri: 'file:///upright.jpg', width: 2400, height: 1600 });
  jest.mocked(recognizeReceipt).mockResolvedValue({
    rows: FIXTURES.multiRateTable.split('\n'), text: FIXTURES.multiRateTable,
  });
});

test('full-photo crop preserves the separately scanned voucher', async () => {
  jest.mocked(scanReceiptDocument).mockResolvedValueOnce(['file:///voucher.jpg']);
  jest.mocked(saveReceiptCrop).mockResolvedValue({ uri: 'file:///cropped-receipt.jpg', width: 1792, height: 1600 });
  jest.mocked(recognizeReceipt)
    .mockResolvedValueOnce({ rows: ['CENTRA', '28/11/2026', 'Total: €3.20', 'Paid by: EFT €2.30'], text: '' })
    .mockResolvedValueOnce({ rows: ['Re-turn', 'Total €0.90'], text: '' });
  await renderRouter('./src/app', { initialUrl: '/scan?fullPhoto=file%3A%2F%2F%2Freceipt.jpg' });
  await fireEvent.press(await screen.findByText('Yes, scan voucher'));
  await showPhoto();
  await fireEvent(await screen.findByLabelText('Captured voucher photo'), 'display');
  expect(screen.getByRole('button', { name: 'Use both' })).toBeDisabled();
  await selectFirstReceipt();
  await fireEvent.press(screen.getByRole('button', { name: 'Apply crop' }));
  await showPhoto();
  await fireEvent(await screen.findByLabelText('Captured voucher photo'), 'display');
  expect(screen.getByLabelText('Captured voucher photo')).toHaveProp('source', { uri: 'file:///voucher.jpg' });
  await fireEvent.press(screen.getByRole('button', { name: 'Use both' }));
  await screen.findByText('Review receipt');
  expect(recognizeReceipt).toHaveBeenNthCalledWith(1, 'file:///cropped-receipt.jpg');
  expect(recognizeReceipt).toHaveBeenNthCalledWith(2, 'file:///voucher.jpg');
});
