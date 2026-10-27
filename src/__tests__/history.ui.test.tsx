import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { insertReceipt, type ReceiptInput } from '@/db/receipts';
import { markOnboarded, testDb } from '@/test/ui';

const receipt = (merchant: string, item: string): ReceiptInput => ({
  merchant, date: '2026-03-14', currency: 'EUR', subtotal: null, discount: null, vat: null, total: 500,
  items: [{ description: item, quantity: null, unitPrice: null, amount: 500, vatCode: null }],
  vatStatus: 'not_identified', vatTreatment: 'unknown', vatLines: [], rawText: '', source: 'ocr', imageUri: null, note: null,
});

test('history search matches merchant or item and shows an empty state', async () => {
  await markOnboarded();
  await insertReceipt(testDb(), receipt('Freshway Market', 'CRISPS'));
  await insertReceipt(testDb(), receipt('Tesco', 'Milk'));

  await renderRouter('./src/app', { initialUrl: '/history' });
  expect(await screen.findByText('2 saved')).toBeOnTheScreen();

  fireEvent.changeText(screen.getByPlaceholderText('Search merchant, item or note'), 'crisps');
  expect(await screen.findByText('1 matching')).toBeOnTheScreen();
  expect(screen.getByText('Freshway Market')).toBeOnTheScreen();
  expect(screen.queryByText('Tesco')).toBeNull();
});
