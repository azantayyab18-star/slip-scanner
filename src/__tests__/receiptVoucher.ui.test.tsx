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

test('ordinary scan detects voucher tender and saves the edited amount', async () => {
  await markOnboarded();
  jest.mocked(scanReceiptDocument).mockResolvedValue(['file:///slip.jpg']);
  const rows = ['CENTRA', '28/11/2026', 'SCONE 1.60', 'CROISSANT 1.60', 'Total: €3.20',
    'Paid by: RR DISCOUNT €0.90', 'Paid by: EFT €2.30', 'NO CHANGE 1 x PET €0.15', 'TOTAL EUR2.30'];
  jest.mocked(recognizeReceipt).mockResolvedValue({ rows, text: rows.join('\n') });
  await renderRouter('./src/app', { initialUrl: '/' });
  await fireEvent.press(await screen.findByText('Scan receipt'));
  await fireEvent.press(await screen.findByText('No'));
  await fireEvent(await screen.findByLabelText('Captured receipt photo'), 'display');
  await fireEvent.press(screen.getByText('Use photo'));
  const voucher = await screen.findByLabelText('Voucher');
  expect(voucher).toHaveDisplayValue('0.90');
  expect(screen.getByLabelText('Discount')).toHaveDisplayValue('');
  expect(screen.queryByText(/Payments and change/)).toBeNull();
  await fireEvent.changeText(voucher, '0.60');
  expect(screen.getByText(/Payments and change/)).toBeOnTheScreen();
  await fireEvent.press(screen.getByText('Confirm & save'));
  await waitFor(async () => expect(await listReceipts(testDb())).toHaveLength(1));
  const [receipt] = await listReceipts(testDb());
  expect(await getReceipt(testDb(), receipt.id)).toMatchObject({ total: 320, voucher: 60, discount: null });
});
