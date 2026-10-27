import { renderRouter, screen } from 'expo-router/testing-library';
import { OcrUnavailableError, recognizeReceipt } from '@/services/ocr';
import { markOnboarded } from '@/test/ui';

test('OCR unavailable (e.g. Expo Go) explains the dev build requirement and offers only a rescan', async () => {
  await markOnboarded();
  (recognizeReceipt as jest.Mock).mockRejectedValue(new OcrUnavailableError());

  await renderRouter('./src/app', { initialUrl: '/process?uri=file%3A%2F%2F%2Ftmp%2Fx.jpg' });
  expect(await screen.findByText('Text recognition needs a development build')).toBeOnTheScreen();
  expect(screen.getByText('Take another photo')).toBeOnTheScreen();
  expect(screen.queryByText('Enter details manually')).toBeNull();
  expect(screen.queryByText('Review receipt')).toBeNull();
});
