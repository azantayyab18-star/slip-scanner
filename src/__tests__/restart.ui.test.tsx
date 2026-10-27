import { renderRouter, screen } from 'expo-router/testing-library';
import { insertReceipt } from '@/db/receipts';
import { markOnboarded, testDb } from '@/test/ui';

test('after a restart, saved state is used: no onboarding, dashboard shows stored receipts', async () => {
  // State written by a previous session to the same database.
  await markOnboarded();
  await insertReceipt(testDb(), {
    merchant: 'Lidl', date: new Date().toISOString().slice(0, 10), currency: 'EUR', items: [], subtotal: null, discount: null,
    vat: 46, total: 246, vatStatus: 'printed', vatTreatment: 'standard', vatLines: [], rawText: '', source: 'ocr', imageUri: null, note: null,
  });
  await renderRouter('./src/app', { initialUrl: '/' });
  expect(await screen.findByText('Recent receipts')).toBeOnTheScreen();
  expect(screen.queryByText('Scan any receipt')).toBeNull();
  expect(screen.getAllByText('€2.46').length).toBeGreaterThan(0);
  expect(screen.getAllByText('Lidl').length).toBeGreaterThan(0);
});
