import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { scanReceiptDocument } from '@/services/documentScanner';
import { recognizeReceipt } from '@/services/ocr';
import { markOnboarded } from '@/test/ui';

jest.mock('@/services/documentScanner', () => ({
  isDocumentScannerAvailable: () => true,
  scanReceiptDocument: jest.fn(),
}));

jest.mock('expo-image', () => ({ Image: 'Image' }));

test('preview and confirm one native page before OCR', async () => {
  await markOnboarded();
  jest.mocked(scanReceiptDocument).mockResolvedValue(['file:///first.jpg', 'file:///second.jpg']);
  jest.mocked(recognizeReceipt).mockResolvedValue({ rows: [], text: '' });
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(await screen.findByText('Scan receipt'));
  await fireEvent.press(await screen.findByText('No'));
  await screen.findByText('Check the photo');
  await fireEvent.press(screen.getByLabelText('Next page'));
  await fireEvent(screen.getByLabelText('Captured receipt photo'), 'display');
  expect(recognizeReceipt).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByText('Use photo'));
  await waitFor(() => expect(recognizeReceipt).toHaveBeenCalledWith('file:///second.jpg'));
});
