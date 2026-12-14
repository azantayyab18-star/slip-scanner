import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { listReceipts } from '@/db/receipts';
import { FIXTURES } from '@/domain/__tests__/fixtures';
import { recognizeReceipt } from '@/services/ocr';
import { markOnboarded, testDb } from '@/test/ui';

test('receipt without printed VAT: estimating from a chosen rate is saved as "estimated"', async () => {
  await markOnboarded();
  (recognizeReceipt as jest.Mock).mockResolvedValue({ rows: FIXTURES.missingVat.split('\n'), text: FIXTURES.missingVat });
  await renderRouter('./src/app', { initialUrl: '/process?uri=file%3A%2F%2F%2Ftmp%2Fy.jpg' });
  expect(await screen.findByDisplayValue('11.75')).toBeOnTheScreen();
  expect(screen.getByText(/No reliable VAT figure/)).toBeOnTheScreen();

  fireEvent.press(screen.getByText('23%'));
  // findBy* waits (and advances renderRouter's fake timers) for the state update.
  // The VAT line editor also holds 2.20, so target the main VAT field by label.
  expect(await screen.findByLabelText('VAT')).toHaveProp('value', '2.20'); // 11.75 × 23/123 = 2.197
  expect(screen.getByText(/Based on a VAT rate you chose/)).toBeOnTheScreen();
  fireEvent.press(screen.getByText('Confirm & save'));
  await waitFor(async () => expect(await listReceipts(testDb())).toHaveLength(1));
  expect((await listReceipts(testDb()))[0]).toMatchObject({ vat: 220, vatStatus: 'estimated' });
});
