import { AI_BACKEND } from '@/config/app';
import { requireSupabase } from './supabase';

export interface RenamedMember {
  id: string;
  name: string;
  email: string;
}

export class OrgApiError extends Error {}

interface RenameResponse {
  error?: unknown;
  member?: unknown;
}

function isRenamedMember(value: unknown): value is RenamedMember {
  if (!value || typeof value !== 'object') return false;
  const member = value as Record<string, unknown>;
  return typeof member.id === 'string'
    && typeof member.name === 'string'
    && typeof member.email === 'string';
}

export async function renameMember(memberId: string, name: string): Promise<RenamedMember> {
  const memberName = name.replace(/\s+/g, ' ').trim();
  if (!memberName) throw new OrgApiError('Enter a member name.');
  if (memberName.length > 80) throw new OrgApiError('The member name must be 80 characters or fewer.');

  const baseUrl = AI_BACKEND.baseUrl.trim().replace(/\/+$/, '');
  if (!/^https?:\/\//i.test(baseUrl)) {
    throw new OrgApiError('The team service is not configured. Contact your administrator.');
  }

  const { data, error } = await requireSupabase().auth.getSession();
  if (error) throw new OrgApiError('Sign in again to rename a member.');
  const accessToken = data.session?.access_token;
  if (!accessToken) throw new OrgApiError('Sign in again to rename a member.');

  let response: Response;
  try {
    response = await fetch(`${baseUrl}/v1/org/members/${encodeURIComponent(memberId)}/name`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-receiptly-token': AI_BACKEND.token,
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ name: memberName }),
    });
  } catch {
    throw new OrgApiError('Could not reach the team service. Check your internet connection.');
  }

  const result = (await response.json().catch(() => ({}))) as RenameResponse;
  if (!response.ok) {
    throw new OrgApiError(typeof result.error === 'string' ? result.error : 'Could not rename the member.');
  }
  if (!isRenamedMember(result.member)) {
    throw new OrgApiError('The team service returned an unexpected response.');
  }
  return result.member;
}
