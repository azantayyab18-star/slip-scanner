import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { installOrganizationSupabase } from '@/test/organization';
import { markOnboarded } from '@/test/ui';

jest.mock('@/config/app', () => ({
  ...jest.requireActual('@/config/app'),
  AI_AVAILABLE: true,
  AI_BACKEND: { baseUrl: 'https://ai.example.test', token: 'test-token' },
}));


test('saving a name updates the member list immediately and closes the prompt', async () => {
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
    ok: true,
    json: async () => ({
      member: { id: 'member-1', name: 'Robert Smith', email: 'bob@example.test' },
    }),
  } as unknown as Response);

  try {
    await renderRouter('./src/app', { initialUrl: '/org-receipts' });
    await screen.findByText('bob@example.test');

    await fireEvent.press(screen.getByLabelText('Rename bob@example.test'));
    expect(await screen.findByText('Rename member')).toBeOnTheScreen();
    expect(screen.getByPlaceholderText('Enter member name').props.value).toBe('');

    await fireEvent.changeText(screen.getByPlaceholderText('Enter member name'), 'Robert Smith');
    await fireEvent.press(screen.getByText('Save'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toContain('/v1/org/members/member-1/name');
    expect(JSON.parse(String(init?.body))).toEqual({ name: 'Robert Smith' });

    expect(await screen.findByText('Robert Smith')).toBeOnTheScreen();
    expect(screen.queryByText('Rename member')).toBeNull();
    expect(screen.queryByText('Add name')).toBeNull();
  } finally {
    fetchMock.mockRestore();
  }
});
