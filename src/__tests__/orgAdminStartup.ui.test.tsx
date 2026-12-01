import { renderRouter, screen } from 'expo-router/testing-library';
import { saveSetting } from '@/db/settings';
import { supabase } from '@/services/supabase';
import { markOnboarded, testDb } from '@/test/ui';

test('an organisation admin sees organisation setup before receipt-sync consent', async () => {
  await markOnboarded();
  await saveSetting(testDb(), 'receiptSyncConsent', 'pending');

  const client = supabase as unknown as { auth: { getSession: jest.Mock } };
  client.auth.getSession.mockResolvedValue({
    data: {
      session: {
        access_token: 'test-access-token',
        refresh_token: 'test-refresh-token',
        token_type: 'bearer',
        expires_in: 3600,
        expires_at: 4_102_444_800,
        user: {
          id: 'admin-without-organization',
          email: 'admin@example.test',
          user_metadata: { account_type: 'organization_admin' },
        },
      },
    },
    error: null,
  });

  await renderRouter('./src/app', { initialUrl: '/' });

  expect(await screen.findByText('Create Organisation')).toBeOnTheScreen();
  expect(screen.queryByText('Opening receipt sync…')).toBeNull();
});
