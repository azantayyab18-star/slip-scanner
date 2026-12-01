import { renderRouter, screen } from 'expo-router/testing-library';
import { insertReceipt } from '@/db/receipts';
import { saveSetting } from '@/db/settings';
import { markOnboarded, testDb } from '@/test/ui';

test('a pending receipt-sync choice opens from a modal route', async () => {
  await markOnboarded();
  await saveSetting(testDb(), 'receiptSyncConsent', 'pending');
  await insertReceipt(
    testDb(),
    {
      merchant: 'Local Test Shop',
      date: '2026-01-01',
      currency: 'EUR',
      items: [],
      subtotal: null,
      discount: null,
      vat: null,
      total: 100,
      vatStatus: 'not_identified',
      vatTreatment: 'unknown',
      vatLines: [],
      rawText: '',
      source: 'manual',
      imageUri: null,
      note: null,
    },
    undefined,
    undefined,
    { ownerUserId: null, organizationId: null, cloudSyncStatus: 'local_only' },
  );

  await renderRouter('./src/app', { initialUrl: '/org-create' });

  expect(await screen.findByText('Your existing receipts')).toBeOnTheScreen();
  expect(screen.getByText('Sync existing receipt details')).toBeOnTheScreen();
});
