import { AccountApiError, deleteAccount } from '../accountApi';
import { requireSupabase } from '../supabase';

jest.mock('@/config/app', () => ({
  AI_BACKEND: { baseUrl: 'https://api.example.test/', token: 'client-token' },
}));

jest.mock('../supabase', () => ({
  requireSupabase: jest.fn(),
}));

const mockRequireSupabase = requireSupabase as jest.Mock;
const mockFetch = jest.fn();

function mockSession(accessToken: string | null = 'access-token', error: Error | null = null) {
  mockRequireSupabase.mockReturnValue({
    auth: {
      getSession: jest.fn(async () => ({
        data: { session: accessToken ? { access_token: accessToken } : null },
        error,
      })),
    },
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockSession();
  global.fetch = mockFetch as unknown as typeof fetch;
});

test('sends an authenticated DELETE to the account endpoint', async () => {
  mockFetch.mockResolvedValue({ ok: true, json: async () => ({ ok: true }) });

  await deleteAccount();

  expect(mockFetch).toHaveBeenCalledWith(
    'https://api.example.test/v1/account',
    expect.objectContaining({
      method: 'DELETE',
      headers: {
        'x-receiptly-token': 'client-token',
        Authorization: 'Bearer access-token',
      },
    }),
  );
});

test('surfaces the server error message', async () => {
  mockFetch.mockResolvedValue({
    ok: false,
    status: 403,
    json: async () => ({ error: 'The session is invalid or expired' }),
  });

  await expect(deleteAccount()).rejects.toThrow('The session is invalid or expired');
  await expect(deleteAccount()).rejects.toBeInstanceOf(AccountApiError);
});

test('refuses to call the server without a session', async () => {
  mockSession(null);

  await expect(deleteAccount()).rejects.toThrow('Sign in again to delete your account.');
  expect(mockFetch).not.toHaveBeenCalled();
});

test('reports a network failure clearly', async () => {
  mockFetch.mockRejectedValue(new Error('offline'));

  await expect(deleteAccount()).rejects.toThrow('Could not reach the account service');
});
