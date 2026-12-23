import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { scanReceiptDocument } from '@/services/documentScanner';
import { recognizeReceipt } from '@/services/ocr';
import { markOnboarded } from '@/test/ui';

jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('@/services/documentScanner', () => ({
  isDocumentScannerAvailable: () => true,
  scanReceiptDocument: jest.fn(),
}));

test('cancelling voucher capture keeps the receipt and allows continuing without it', async () => {
  await markOnboarded();
  jest.mocked(scanReceiptDocument).mockResolvedValueOnce(['file:///receipt.jpg']).mockResolvedValueOnce(null);
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(await screen.findByText('Scan receipt'));
  await fireEvent.press(await screen.findByText('Yes, scan voucher'));
  await fireEvent.press(await screen.findByText('No'));
  expect(screen.getByLabelText('Captured receipt photo')).toHaveProp('source', { uri: 'file:///receipt.jpg' });
  expect(screen.queryByLabelText('Captured voucher photo')).toBeNull();
  expect(scanReceiptDocument).toHaveBeenCalledTimes(2);
  expect(recognizeReceipt).not.toHaveBeenCalled();
});
