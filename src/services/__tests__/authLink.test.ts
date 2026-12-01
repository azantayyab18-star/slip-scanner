import { isSupportedTokenType, parseAuthLink } from '../authLink';

describe('parseAuthLink', () => {
  it('extracts a PKCE code from the query string', () => {
    expect(parseAuthLink('receiptly://auth/callback?code=abc123')).toEqual({
      kind: 'code',
      code: 'abc123',
    });
  });

  it('reads query params before the hash', () => {
    const url = 'receiptly://auth/callback?token_hash=th&type=signup#access_token=x&refresh_token=y';
    expect(parseAuthLink(url)).toEqual({ kind: 'token_hash', tokenHash: 'th', type: 'signup' });
  });

  it('falls back to the hash for token_hash and type', () => {
    expect(parseAuthLink('receiptly://auth/callback#token_hash=th&type=recovery')).toEqual({
      kind: 'token_hash',
      tokenHash: 'th',
      type: 'recovery',
    });
  });

  it('extracts session tokens from the hash', () => {
    expect(parseAuthLink('receiptly://auth/callback#access_token=at&refresh_token=rt')).toEqual({
      kind: 'session_tokens',
      accessToken: 'at',
      refreshToken: 'rt',
    });
  });

  it('prefers error_description over all other branches', () => {
    const url =
      'receiptly://auth/callback?code=abc&error_description=Link%20expired#access_token=at&refresh_token=rt';
    expect(parseAuthLink(url)).toEqual({ kind: 'error', message: 'Link expired' });
  });

  it('reads error_description from the hash too', () => {
    expect(parseAuthLink('receiptly://auth/callback#error_description=Broken')).toEqual({
      kind: 'error',
      message: 'Broken',
    });
  });

  it('returns noop for a code in the hash only (matching the original parser)', () => {
    expect(parseAuthLink('receiptly://auth/callback#code=abc')).toEqual({ kind: 'noop' });
  });

  it('returns a token_hash branch with null type when no type is present', () => {
    expect(parseAuthLink('receiptly://auth/callback?token_hash=th')).toEqual({
      kind: 'token_hash',
      tokenHash: 'th',
      type: null,
    });
    expect(isSupportedTokenType(null)).toBe(false);
  });

  it('returns noop for arbitrary garbage input without throwing', () => {
    expect(parseAuthLink('')).toEqual({ kind: 'noop' });
    expect(parseAuthLink('not a url at all')).toEqual({ kind: 'noop' });
    expect(parseAuthLink('receiptly://auth/callback')).toEqual({ kind: 'noop' });
  });

  it('treats a missing refresh_token as noop', () => {
    expect(parseAuthLink('receiptly://auth/callback#access_token=at')).toEqual({ kind: 'noop' });
  });

  it('recognizes the Expo Go dev link shape', () => {
    expect(parseAuthLink('exp://192.168.1.10:8081/--/auth/callback?code=xyz')).toEqual({
      kind: 'code',
      code: 'xyz',
    });
  });
});
