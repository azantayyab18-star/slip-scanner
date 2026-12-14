import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { listReceipts } from '@/db/receipts';
import { FIXTURES } from '@/domain/__tests__/fixtures';
import { recognizeReceipt } from '@/services/ocr';
import { markOnboarded, testDb } from '@/test/ui';

test('a receipt whose VAT rate and subtotal were derived is reviewed before saving', async () => {
  await markOnboarded();
  (recognizeReceipt as jest.Mock).mockResolvedValue({
    rows: FIXTURES.vatTableWithoutRates.split('\n'),
    text: FIXTURES.vatTableWithoutRates,
  });
  await renderRouter('./src/app', { initialUrl: '/process?uri=file%3A%2F%2F%2Ftmp%2Fy.jpg' });

  // The review screen is the gate: nothing is saved until the user confirms.
  expect(await screen.findByText('Review receipt')).toBeOnTheScreen();
  expect(await screen.findByDisplayValue('5.63')).toBeOnTheScreen();
  expect(screen.getByDisplayValue('6.50')).toBeOnTheScreen();
  expect(screen.getByDisplayValue('0.87')).toBeOnTheScreen();
  expect(screen.getAllByText('Calculated · please check').length).toBeGreaterThanOrEqual(2);
  expect(screen.getByText(/VAT rate was inferred/)).toBeOnTheScreen();
  expect(await listReceipts(testDb())).toHaveLength(0);

  fireEvent.press(screen.getByText('Confirm & save'));

  await waitFor(async () => expect(await listReceipts(testDb())).toHaveLength(1));
  const [saved] = await listReceipts(testDb());
  expect(saved).toMatchObject({ subtotal: 563, vat: 87, total: 650, vatStatus: 'calculated' });
  // Provenance survives the round trip, so a later edit still shows Calculated.
  expect(saved.sources).toMatchObject({ subtotal: 'calculated', vat: 'calculated', total: 'printed' });
});
