import { fireEvent, renderRouter, screen, waitFor } from 'expo-router/testing-library';
import { supabase } from '@/services/supabase';
import { markOnboarded } from '@/test/ui';

jest.mock('@/config/app', () => ({
  ...jest.requireActual('@/config/app'),
  AI_AVAILABLE: true,
  AI_BACKEND: { baseUrl: 'https://ai.example.test', token: 'test-token' },
}));

function installOrganizationSupabase() {
  const client = supabase as unknown as { from: jest.Mock };
  client.from.mockImplementation((table: string) => {
    const chain = {
      select() { return chain; },
      eq() { return chain; },
      is() { return chain; },
      order() { return chain; },
      maybeSingle() {
        return Promise.resolve({
          data: table === 'organization_members'
            ? { organization_id: 'org-1', role: 'admin' }
            : null,
          error: null,
        });
      },
      single() {
        return Promise.resolve({
          data: table === 'organizations' ? { name: 'Acme Ltd' } : null,
          error: null,
        });
      },
      upsert() { return Promise.resolve({ error: null }); },
      delete() { return chain; },
      then(onfulfilled: (value: { data: unknown[]; error: null }) => unknown) {
        const data = table === 'organization_members'
          ? [{
            user_id: 'admin-1',
            email: 'admin@example.test',
            display_name: 'Alice Admin',
            role: 'admin',
            joined_at: '2026-01-01T00:00:00.000Z',
          }]
          : [];
        return Promise.resolve({ data, error: null }).then(onfulfilled);
      },
    };
    return chain;
  });
}

function textField(label: string) {
  const input = screen
    .getAllByLabelText(label)
    .find((node) => typeof node.props.onChangeText === 'function');
  if (!input) throw new Error(`No text field labelled ${label}`);
  return input;
}

test('invite form requires a member name and sends it in the request body', async () => {
  await markOnboarded();
  installOrganizationSupabase();
  const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({
    ok: true,
    json: async () => ({ ok: true }),
  } as unknown as Response);

  try {
    await renderRouter('./src/app', { initialUrl: '/org-members' });
    expect(await screen.findByText('Invite a member')).toBeOnTheScreen();

    await fireEvent.press(screen.getByText('Send email invitation'));
    expect(await screen.findByText(/Enter the member/)).toBeOnTheScreen();
    expect(fetchMock).not.toHaveBeenCalled();

    await fireEvent.changeText(screen.getByPlaceholderText('e.g. Jane Murphy'), 'New Member');
    await fireEvent.changeText(screen.getByPlaceholderText('name@example.com'), 'new@example.test');
    await fireEvent.press(screen.getByText('Send email invitation'));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      organizationId: 'org-1',
      email: 'new@example.test',
      name: 'New Member',
    });
    await waitFor(() => expect(textField('Member name').props.value).toBe(''));
    expect(textField('Member email').props.value).toBe('');
  } finally {
    fetchMock.mockRestore();
  }
});
