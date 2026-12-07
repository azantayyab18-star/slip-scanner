import { AI_BACKEND } from '@/config/app';
import { requireSupabase } from './supabase';

export class AccountApiError extends Error {}

interface ErrorResponse {
  error?: unknown;
}

/**
 * Permanently delete the signed-in account from the server.
 *
 * The backend verifies the Supabase access token and removes the auth user;
 * cascading foreign keys then remove synced receipt records, organisation
 * memberships and invitations. Local receipts on this device are untouched.
 */
export async function deleteAccount(): Promise<void> {
  const baseUrl = AI_BACKEND.baseUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new AccountApiError('Account deletion is not configured. Contact support.');
  }

  const { data, error } = await requireSupabase().auth.getSession();
  if (error) throw new AccountApiError('Sign in again to delete your account.');
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new AccountApiError('Sign in again to delete your account.');

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/v1/account`, {
      method: 'DELETE',
      headers: {
        'x-receiptly-token': AI_BACKEND.token,
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch {
    throw new AccountApiError('Could not reach the account service. Check your internet connection.');
  }

  if (!response.ok) {
    const result = (await response.json().catch(() => ({}))) as ErrorResponse;
    throw new AccountApiError(
      typeof result.error === 'string' ? result.error : 'Could not delete your account. Please try again.',
    );
  }
}
