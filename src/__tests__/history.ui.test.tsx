import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import type { ReceiptInput } from '@/db/receipts';
import { insertTestReceipt, markOnboarded, testDb } from '@/test/ui';

const receipt = (merchant: string, note: string): ReceiptInput => ({
  merchant, date: '2026-03-14', currency: 'EUR', subtotal: null, discount: null, vat: null, total: 500,
  vatStatus: 'not_identified', vatTreatment: 'unknown', vatLines: [], rawText: '', source: 'ocr', imageUri: null, note,
});

test('history search matches merchant or note and shows an empty state', async () => {
  await markOnboarded();
  await insertTestReceipt(testDb(), receipt('Freshway Market', 'CRISPS'));
  await insertTestReceipt(testDb(), receipt('Tesco', 'Milk'));

  await renderRouter('./src/app', { initialUrl: '/history' });
  expect(await screen.findByText('2 saved')).toBeOnTheScreen();

  fireEvent.changeText(screen.getByPlaceholderText('Search merchant or note'), 'crisps');
  expect(await screen.findByText('1 matching')).toBeOnTheScreen();
  expect(screen.getByText('Freshway Market')).toBeOnTheScreen();
  expect(screen.queryByText('Tesco')).toBeNull();
});
