import { renderRouter, screen } from 'expo-router/testing-library';
import { installOrganizationSupabase } from '@/test/organization';
import { markOnboarded } from '@/test/ui';

jest.mock('@/config/app', () => ({
  ...jest.requireActual('@/config/app'),
  AI_AVAILABLE: true,
  AI_BACKEND: { baseUrl: 'https://ai.example.test', token: 'test-token' },
}));


test('admin sees a rename pencil and an add-name hint for unnamed members', async () => {
  await markOnboarded();
  installOrganizationSupabase({
    membership: { organization_id: 'org-1', role: 'admin' },
    organization: { name: 'Acme Ltd' },
    members: [
      {
        user_id: 'admin-1',
        email: 'alice@example.test',
        display_name: 'Alice Admin',
        role: 'admin',
        joined_at: '2026-01-01T00:00:00.000Z',
      },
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

  expect(await screen.findByText('bob@example.test')).toBeOnTheScreen();
  expect(screen.getByLabelText('Rename bob@example.test')).toBeOnTheScreen();
  expect(screen.getByLabelText('Rename Alice Admin')).toBeOnTheScreen();
  expect(screen.getByText('Add name')).toBeOnTheScreen();
});
