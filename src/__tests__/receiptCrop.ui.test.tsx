import * as ImagePicker from 'expo-image-picker';
import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { FIXTURES } from '@/domain/__tests__/fixtures';
import { recognizeReceipt } from '@/services/ocr';
import { prepareReceiptPhoto, saveReceiptCrop } from '@/services/receiptCrop';
import { markOnboarded, testDb } from '@/test/ui';
import { listReceipts } from '@/db/receipts';

jest.mock('expo-image', () => ({ Image: 'Image' }));
jest.mock('expo-image-picker', () => ({ launchImageLibraryAsync: jest.fn() }));
jest.mock('@/services/documentScanner', () => ({
  isDocumentScannerAvailable: () => true,
  scanReceiptDocument: jest.fn(),
}));
jest.mock('@/services/receiptCrop', () => ({
  prepareReceiptPhoto: jest.fn(),
  saveReceiptCrop: jest.fn(),
}));

async function showPhoto() {
  await fireEvent(await screen.findByLabelText('Captured receipt photo'), 'display');
}
async function selectFirstReceipt() {
  await fireEvent.press(screen.getByRole('button', { name: 'Crop receipt' }));
  await fireEvent(screen.getByTestId('receipt-crop-stage'), 'layout', { nativeEvent: { layout: { width: 360, height: 520 } } });
  await fireEvent(await screen.findByLabelText('Receipt photo to crop'), 'load', { nativeEvent: {} });
  const corner = screen.getByLabelText('Bottom right crop corner');
  await fireEvent(corner, 'responderGrant', { nativeEvent: { pageX: 338, pageY: 380 } });
  await fireEvent(corner, 'responderMove', { nativeEvent: { pageX: 258, pageY: 380, touches: [{}] } });
  await fireEvent(corner, 'responderRelease');
}

beforeEach(async () => {
  await markOnboarded();
  jest.mocked(prepareReceiptPhoto).mockResolvedValue({ uri: 'file:///upright.jpg', width: 2400, height: 1600 });
  jest.mocked(recognizeReceipt).mockResolvedValue({
    rows: FIXTURES.multiRateTable.split('\n'), text: FIXTURES.multiRateTable,
  });
});

test('gallery blocks OCR until one crop is saved, even when a crop fails or is cancelled', async () => {
  jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue({
    canceled: false,
    assets: [{ uri: 'file:///original.jpg', width: 2400, height: 1600 }],
  });
  jest.mocked(saveReceiptCrop)
    .mockRejectedValueOnce(new Error('Temporary write failure'))
    .mockResolvedValueOnce({ uri: 'file:///only-first-receipt.jpg', width: 1792, height: 1600 });
  await renderRouter('./src/app');
  await fireEvent.press(await screen.findByRole('button', { name: 'Import' }));
  await showPhoto();
  expect(screen.getByRole('button', { name: 'Use photo' })).toBeDisabled();
  await fireEvent.press(screen.getByRole('button', { name: 'Crop receipt' }));
  await fireEvent.press(screen.getByRole('button', { name: 'Cancel crop' }));
  await showPhoto();
  expect(screen.getByRole('button', { name: 'Use photo' })).toBeDisabled();
  await selectFirstReceipt();
  expect(prepareReceiptPhoto).toHaveBeenCalledWith('file:///original.jpg');
  await fireEvent.press(screen.getByRole('button', { name: 'Apply crop' }));
  expect(await screen.findByText(/Could not save the crop/)).toBeOnTheScreen();
  expect(recognizeReceipt).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Apply crop' }));
  expect(await screen.findByLabelText('Captured receipt photo')).toHaveProp('source', { uri: 'file:///only-first-receipt.jpg' });
  expect(saveReceiptCrop).toHaveBeenLastCalledWith('file:///upright.jpg', { originX: 0, originY: 0, width: 1792, height: 1600 });
  await showPhoto();
  await fireEvent.press(screen.getByRole('button', { name: 'Use photo' }));
  expect(await screen.findByText('Review receipt')).toBeOnTheScreen();
  expect(recognizeReceipt).toHaveBeenCalledTimes(1);
  expect(recognizeReceipt).toHaveBeenCalledWith('file:///only-first-receipt.jpg');
  await fireEvent.press(screen.getByText('Confirm & save'));
  await waitFor(async () => expect(await listReceipts(testDb())).toHaveLength(1));
  expect((await listReceipts(testDb()))[0]).toMatchObject({ imageUri: 'file:///only-first-receipt.jpg', total: 1653, vat: 250, date: '2026-03-14' });
});
