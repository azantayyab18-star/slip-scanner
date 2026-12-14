import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { listReceipts } from '@/db/receipts';
import { FIXTURES } from '@/domain/__tests__/fixtures';
import { recognizeReceipt } from '@/services/ocr';
import { markOnboarded, testDb } from '@/test/ui';

test('editing a calculated VAT line recalculates total VAT before the user confirms', async () => {
  await markOnboarded();
  (recognizeReceipt as jest.Mock).mockResolvedValue({
    rows: FIXTURES.vatTableWithoutRates.split('\n'),
    text: FIXTURES.vatTableWithoutRates,
  });
  await renderRouter('./src/app', { initialUrl: '/process?uri=file%3A%2F%2F%2Ftmp%2Fy.jpg' });

  expect(await screen.findByDisplayValue('0.87')).toBeOnTheScreen();
  // Correct the first line's net and clear its old VAT; the printed gross stays,
  // so VAT becomes gross − net and total VAT must be re-summed.
  await fireEvent.changeText(screen.getAllByLabelText('Line net')[0], '2.00');
  await fireEvent.changeText(screen.getAllByLabelText('Line VAT')[0], '');
  await waitFor(() => expect(screen.getAllByDisplayValue('2.00').length).toBeGreaterThan(0));
  await fireEvent(screen.getAllByLabelText('Line net')[0], 'blur');

  // 3.20 gross − 2.00 net = 1.20, plus the second line's 0.27.
  await waitFor(() => expect(screen.getByLabelText('VAT')).toHaveProp('value', '1.47'));
  expect(screen.getAllByText('Calculated · please check').length).toBeGreaterThanOrEqual(1);

  fireEvent.press(screen.getByText('Confirm & save'));

  await waitFor(async () => expect(await listReceipts(testDb())).toHaveLength(1));
  const [saved] = await listReceipts(testDb());
  expect(saved).toMatchObject({ subtotal: 563, vat: 147, total: 650, vatStatus: 'calculated' });
  expect(saved.sources?.vat).toBe('calculated');
});
