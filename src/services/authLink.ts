/**
 * Pure auth-link parsing for Supabase email deep links.
 *
 * Extracted from the inline parsing in `handleAuthCallback`
 * (src/state/AppState.tsx) so it can be unit-tested without React Native
 * Linking. The parsing rules are intentionally identical to the original
 * inline implementation:
 *
 * - Query params are taken from the substring between `?` and `#`.
 * - Hash params are taken from the substring after the first `#`.
 * - `error_description` (query first, then hash) wins over every other branch.
 * - `code` is read from the query string only and is the preferred branch.
 * - Then `token_hash` (query, falling back to hash) with `type`
 *   (query, falling back to hash).
 * - Then `access_token` + `refresh_token` from the hash.
 * - Anything else is a no-op.
 */

export type AuthLink =
  | { kind: 'code'; code: string }
  | { kind: 'token_hash'; tokenHash: string; type: string | null }
  | { kind: 'session_tokens'; accessToken: string; refreshToken: string }
  | { kind: 'error'; message: string }
  | { kind: 'noop' };

/** Verification types supported by the `verifyOtp` token_hash branch. */
export const TOKEN_HASH_TYPES = [
  'signup',
  'invite',
  'magiclink',
  'recovery',
  'email_change',
  'email',
] as const;

export type SupportedTokenType = (typeof TOKEN_HASH_TYPES)[number];

export function isSupportedTokenType(type: string | null): type is SupportedTokenType {
  return type !== null && (TOKEN_HASH_TYPES as readonly string[]).includes(type);
}

export function parseAuthLink(url: string): AuthLink {
  const query = new URLSearchParams(url.split('?')[1]?.split('#')[0] ?? '');
  const hash = new URLSearchParams(url.split('#')[1] ?? '');

  const errorDescription = query.get('error_description') ?? hash.get('error_description');
  if (errorDescription) return { kind: 'error', message: errorDescription };

  const code = query.get('code');
  if (code) return { kind: 'code', code };

  const tokenHash = query.get('token_hash') ?? hash.get('token_hash');
  if (tokenHash) {
    const type = query.get('type') ?? hash.get('type');
    return { kind: 'token_hash', tokenHash, type };
  }

  const accessToken = hash.get('access_token');
  const refreshToken = hash.get('refresh_token');
  if (accessToken && refreshToken) {
    return { kind: 'session_tokens', accessToken, refreshToken };
  }

  return { kind: 'noop' };
}
