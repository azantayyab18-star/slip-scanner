import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { getReceipt } from '@/db/receipts';
import { deleteReceiptImage } from '@/services/images';
import { insertTestReceipt, markOnboarded, testDb } from '@/test/ui';

test('receipt details shows saved values; delete removes the receipt and its image', async () => {
  await markOnboarded();
  const id = await insertTestReceipt(testDb(), {
    merchant: 'Delete Me', date: '2026-05-01', currency: 'EUR', items: [], subtotal: null, discount: null, vat: 23, total: 123,
    vatStatus: 'printed', vatTreatment: 'standard', vatLines: [], rawText: '', source: 'manual', imageUri: 'file:///img.jpg', note: null,
  });
  await renderRouter('./src/app', { initialUrl: `/receipt/${id}` });
  expect(await screen.findByText('Delete Me')).toBeOnTheScreen();
  expect(screen.getAllByText('€1.23').length).toBeGreaterThan(0);
  expect(screen.getByText('€0.23')).toBeOnTheScreen();

  fireEvent.press(screen.getByText('Delete receipt'));
  await waitFor(async () => expect(await getReceipt(testDb(), id)).toBeNull());
  expect(deleteReceiptImage).toHaveBeenCalledWith('file:///img.jpg');
});
