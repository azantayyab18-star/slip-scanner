import { fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';
import { getReceipt, listReceipts } from '@/db/receipts';
import { FIXTURES } from '@/domain/__tests__/fixtures';
import { recognizeReceipt } from '@/services/ocr';
import { markOnboarded, testDb } from '@/test/ui';

test('OCR → review shows parsed values → save persists → history search', async () => {
  await markOnboarded();
  (recognizeReceipt as jest.Mock).mockResolvedValue({ rows: FIXTURES.multiRateTable.split('\n'), text: FIXTURES.multiRateTable });

  await renderRouter('./src/app', { initialUrl: '/process?uri=file%3A%2F%2F%2Ftmp%2Fr.jpg' });
  expect(await screen.findByText('Review receipt')).toBeOnTheScreen();
  expect(recognizeReceipt).toHaveBeenCalledWith('file:///tmp/r.jpg');
  expect(screen.getByDisplayValue('Freshway Market')).toBeOnTheScreen();
  expect(screen.getByDisplayValue('2026-03-14')).toBeOnTheScreen();
  expect(screen.getAllByDisplayValue('16.53')).toHaveLength(2); // total and subtotal
  expect(screen.getByDisplayValue('2.50')).toBeOnTheScreen();
  expect(screen.getByText(/Taken directly from the receipt/)).toBeOnTheScreen();

  fireEvent.press(screen.getByText('Confirm & save'));
  await waitFor(async () => expect(await listReceipts(testDb())).toHaveLength(1));
  const [saved] = await listReceipts(testDb());
  expect(saved).toMatchObject({ merchant: 'Freshway Market', total: 1653, vat: 250, vatStatus: 'printed', date: '2026-03-14' });
  const full = await getReceipt(testDb(), saved.id);
  expect(full?.items).toHaveLength(4);
  expect(full?.vatLines).toHaveLength(3);
  expect(await screen.findByText('TOTAL PAID')).toBeOnTheScreen();

  await testRouter.navigate('/history');
  expect(await screen.findByText('1 saved')).toBeOnTheScreen();
  expect(screen.getByText('Freshway Market')).toBeOnTheScreen();
});
