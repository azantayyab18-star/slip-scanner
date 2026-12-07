import { act, fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';
import { deleteAccount } from '@/services/accountApi';
import { supabase } from '@/services/supabase';
import { markOnboarded } from '@/test/ui';

jest.mock('@/services/accountApi', () => ({
  deleteAccount: jest.fn(async () => undefined),
}));

test('deleting the account calls the server, clears the local session and returns to sign-in', async () => {
  await markOnboarded();

  const client = supabase as unknown as { auth: Record<string, jest.Mock> };
  let authCallback: ((event: string, session: unknown) => void) | null = null;
  let signOutOptions: unknown = null;

  client.auth.onAuthStateChange.mockImplementation(
    (cb: (event: string, session: unknown) => void) => {
      authCallback = cb;
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    },
  );
  client.auth.signOut.mockImplementation(async (options: unknown) => {
    signOutOptions = options;
    authCallback?.('SIGNED_OUT', null);
    return { error: null };
  });

  await renderRouter('./src/app', { initialUrl: '/' });
  await screen.findByText('Scan your first receipt');

  await act(async () => {
    testRouter.navigate('/settings');
  });
  await screen.findByText('Delete account');

  await act(async () => {
    fireEvent.press(screen.getByText('Delete account'));
  });

  expect(deleteAccount).toHaveBeenCalledTimes(1);
  await waitFor(() => expect(client.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }));
  expect(signOutOptions).toEqual({ scope: 'local' });

  // The account screen is the observable signed-out state.
  await screen.findByText('Create account');
  expect(screen.queryByText('Delete account')).toBeNull();
});
