import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { loadSettings } from '@/db/settings';
import { testDb } from '@/test/ui';

test('first launch shows onboarding; Skip persists and lands on the empty dashboard', async () => {
  await renderRouter('./src/app', { initialUrl: '/' });
  expect(await screen.findByText('Scan any receipt')).toBeOnTheScreen();
  fireEvent.press(screen.getByText('Skip'));
  expect(await screen.findByText('Scan your first receipt')).toBeOnTheScreen();
  expect((await loadSettings(testDb())).onboardingComplete).toBe(true);
});
