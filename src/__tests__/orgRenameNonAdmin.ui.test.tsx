import { renderRouter, screen } from 'expo-router/testing-library';
import { installOrganizationSupabase } from '@/test/organization';
import { markOnboarded } from '@/test/ui';

jest.mock('@/config/app', () => ({
  ...jest.requireActual('@/config/app'),
  AI_AVAILABLE: true,
  AI_BACKEND: { baseUrl: 'https://ai.example.test', token: 'test-token' },
}));


test('non-admin members do not see the rename pencil', async () => {
  await markOnboarded();
  installOrganizationSupabase({
    membership: { organization_id: 'org-1', role: 'member' },
    organization: { name: 'Acme Ltd' },
    members: [
      {
        user_id: 'member-1',
        email: 'bob@example.test',
        display_name: null,
        role: 'member',
        joined_at: '2026-01-02T00:00:00.000Z',
      },
    ],
    receipts: [],
  });

  await renderRouter('./src/app', { initialUrl: '/org-receipts' });

  expect(await screen.findByText(/Only an organisation administrator/)).toBeOnTheScreen();
  expect(screen.queryByLabelText(/^Rename /)).toBeNull();
});
