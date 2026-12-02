import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { installOrganizationSupabase } from '@/test/organization';
import { markOnboarded } from '@/test/ui';

jest.mock('@/config/app', () => ({
  ...jest.requireActual('@/config/app'),
  AI_AVAILABLE: true,
  AI_BACKEND: { baseUrl: 'https://ai.example.test', token: 'test-token' },
}));


test('a failed rename shows an inline error and keeps the prompt open', async () => {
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
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: false,
    status: 400,
    json: async () => ({ error: 'Could not rename the member.' }),
  } as unknown as Response);

  try {
    await renderRouter('./src/app', { initialUrl: '/org-receipts' });
    await screen.findByText('bob@example.test');

    await fireEvent.press(screen.getByLabelText('Rename bob@example.test'));
    await screen.findByText('Rename member');
    await fireEvent.changeText(screen.getByPlaceholderText('Enter member name'), 'Robert Smith');
    await fireEvent.press(screen.getByText('Save'));

    expect(await screen.findByText('Could not rename the member.')).toBeOnTheScreen();
    expect(screen.getByText('Rename member')).toBeOnTheScreen();
    expect(screen.getByPlaceholderText('Enter member name').props.value).toBe('Robert Smith');
  } finally {
    fetchMock.mockRestore();
  }
});
