import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { installOrganizationSupabase } from '@/test/organization';
import { markOnboarded } from '@/test/ui';

jest.mock('@/config/app', () => ({
  ...jest.requireActual('@/config/app'),
  AI_AVAILABLE: true,
  AI_BACKEND: { baseUrl: 'https://ai.example.test', token: 'test-token' },
}));


test('tapping the rename pencil does not expand the member row', async () => {
  await markOnboarded();
  installOrganizationSupabase({
    membership: { organization_id: 'org-1', role: 'admin' },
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
  await screen.findByText('bob@example.test');

  await fireEvent.press(screen.getByLabelText('Rename bob@example.test'));

  expect(await screen.findByText('Rename member')).toBeOnTheScreen();
  expect(screen.getByLabelText('Member name')).toBeOnTheScreen();
  expect(screen.getByLabelText('Cancel')).toBeOnTheScreen();
  expect(screen.getByLabelText('Save')).toBeOnTheScreen();
  expect(screen.queryByText('No saved slips yet')).toBeNull();
});
