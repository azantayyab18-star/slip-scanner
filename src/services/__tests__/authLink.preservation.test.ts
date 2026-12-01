/**
 * Preservation property test — Property 2, task 2.2:
 * "Callback parser handles all link shapes without throwing"
 *
 * **Validates: Requirements 2.3, 2.5**
 *
 * Written BEFORE the fix; EXPECTED TO PASS on the unfixed code. The pure
 * parser `parseAuthLink` (extracted in task 1.1 from handleAuthCallback)
 * already selects a single correct branch for every observed link shape;
 * only the inputs reaching it change after the fix (PKCE `?code=` links
 * arrive instead of implicit-flow hash links). This property pins that
 * behavior so the fix cannot regress it.
 *
 * Observation (from the unit suite, src/services/__tests__/authLink.test.ts):
 *   - `?code=` query links            → kind 'code'
 *   - `?token_hash&type=` query links → kind 'token_hash'
 *   - `#token_hash&type=` hash links  → kind 'token_hash'
 *   - `#access_token&refresh_token`   → kind 'session_tokens'
 *   - `error_description` (query/hash)→ kind 'error'
 *   - everything else (incl. garbage)→ kind 'noop'
 *
 * No fast-check dependency exists in the project, so a seeded
 * hand-rolled randomized generator (mulberry32) is used — same pattern as
 * the signUpOutcome bug-condition test. No new dependencies.
 */
import { isSupportedTokenType, parseAuthLink, type AuthLink } from '../authLink';

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) — deterministic per seed, reproducible samples.
// ---------------------------------------------------------------------------
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randomToken(rand: () => number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const len = 16 + Math.floor(rand() * 48);
  let out = '';
  for (let i = 0; i < len; i += 1) out += chars[Math.floor(rand() * chars.length)];
  return out;
}

function randomBase(rand: () => number): string {
  const bases = [
    'receiptly://auth/callback',
    `exp://192.168.${1 + Math.floor(rand() * 254)}.${1 + Math.floor(rand() * 254)}:8081/--/auth/callback`,
    'https://localhost:3000/auth/callback',
  ];
  return bases[Math.floor(rand() * bases.length)];
}

const TOKEN_TYPES = ['signup', 'invite', 'magiclink', 'recovery', 'email_change', 'email'];

/** Payload kinds the parser may signal (exactly one per result). */
function payloadKindsOf(result: AuthLink): string[] {
  const kinds: string[] = [];
  if (result.kind === 'code') kinds.push('code');
  if (result.kind === 'token_hash') kinds.push('token_hash');
  if (result.kind === 'session_tokens') kinds.push('session_tokens');
  if (result.kind === 'error') kinds.push('error');
  if (result.kind === 'noop') kinds.push('noop');
  return kinds;
}

type Sample = { url: string; expectKind: AuthLink['kind']; expectPayload?: Record<string, string> };

function generateSamples(count: number, seed: number): Sample[] {
  const rand = mulberry32(seed);
  const samples: Sample[] = [];
  for (let i = 0; i < count; i += 1) {
    const base = randomBase(rand);
    const shape = rand();
    if (shape < 0.25) {
      // PKCE code link (query only)
      const code = randomToken(rand);
      samples.push({ url: `${base}?code=${code}`, expectKind: 'code', expectPayload: { code } });
    } else if (shape < 0.45) {
      // token_hash + type in the query
      const tokenHash = randomToken(rand);
      const type = TOKEN_TYPES[Math.floor(rand() * TOKEN_TYPES.length)];
      samples.push({
        url: `${base}?token_hash=${tokenHash}&type=${type}`,
        expectKind: 'token_hash',
        expectPayload: { tokenHash, type },
      });
    } else if (shape < 0.6) {
      // token_hash + type in the hash
      const tokenHash = randomToken(rand);
      const type = TOKEN_TYPES[Math.floor(rand() * TOKEN_TYPES.length)];
      samples.push({
        url: `${base}#token_hash=${tokenHash}&type=${type}`,
        expectKind: 'token_hash',
        expectPayload: { tokenHash, type },
      });
    } else if (shape < 0.75) {
      // implicit-flow session tokens in the hash (current unfixed shape)
      const at = randomToken(rand);
      const rt = randomToken(rand);
      samples.push({
        url: `${base}#access_token=${at}&refresh_token=${rt}`,
        expectKind: 'session_tokens',
        expectPayload: { accessToken: at, refreshToken: rt },
      });
    } else if (shape < 0.85) {
      // error_description link (query or hash) — must win over everything
      const message = encodeURIComponent('Link%20has%20expired%20or%20is%20invalid');
      const where = rand() < 0.5 ? `?error_description=${message}&code=${randomToken(rand)}` : `#error_description=${message}`;
      samples.push({
        url: `${base}${where}`,
        expectKind: 'error',
        expectPayload: { message: 'Link%20has%20expired%20or%20is%20invalid' },
      });
    } else if (shape < 0.95) {
      // garbage strings — must not throw
      const garbage = [
        '',
        'not a url at all',
        ':::;;??##',
        `${randomToken(rand)}${randomToken(rand)}`,
        'receiptly://auth/callback',
        '#?&?',
      ];
      samples.push({ url: garbage[Math.floor(rand() * garbage.length)], expectKind: 'noop' });
    } else {
      // bare base with no payload — noop
      samples.push({ url: base, expectKind: 'noop' });
    }
  }
  return samples;
}

// ---------------------------------------------------------------------------
// Property: for every generated link shape, parseAuthLink either selects
// exactly ONE correct branch or a typed error — never throws, never returns
// two payload kinds at once.
// ---------------------------------------------------------------------------
describe('Property 2 (preservation): parseAuthLink handles all link shapes without throwing', () => {
  const samples = generateSamples(300, 20250610);

  test.each(samples.map((s, i) => [i, s] as const))(
    'sample %#: %s selects exactly one branch without throwing',
    (_i, sample) => {
      let result: AuthLink;
      // Never throws uncaught — the preservation guarantee (Req 2.5).
      expect(() => {
        result = parseAuthLink(sample.url);
      }).not.toThrow();
      result = parseAuthLink(sample.url);

      // Exactly one branch selected — never two payload kinds at once.
      const kinds = payloadKindsOf(result);
      expect(kinds).toHaveLength(1);

      // The selected branch matches the observed behavior for that shape.
      expect(result.kind).toBe(sample.expectKind);

      // Payload values round-trip when the shape defines them.
      if (sample.expectPayload) {
        for (const [key, value] of Object.entries(sample.expectPayload)) {
          expect((result as unknown as Record<string, string>)[key]).toBe(value);
        }
      }

      // token_hash branch always carries a supported or null type (Req 2.3).
      if (result.kind === 'token_hash') {
        expect(typeof result.tokenHash).toBe('string');
        expect(result.tokenHash.length).toBeGreaterThan(0);
        expect(result.type === null || isSupportedTokenType(result.type)).toBe(true);
      }
    },
  );

  test('deterministic: the same seed reproduces the same parse results', () => {
    const a = generateSamples(100, 20250611).map((s) => [s.url, parseAuthLink(s.url).kind]);
    const b = generateSamples(100, 20250611).map((s) => [s.url, parseAuthLink(s.url).kind]);
    expect(a).toEqual(b);
  });

  test('priority order is preserved: error > code > token_hash > session_tokens', () => {
    const rand = mulberry32(20250612);
    for (let i = 0; i < 50; i += 1) {
      const base = randomBase(rand);
      const all = `${base}?error_description=x&code=${randomToken(
        rand,
      )}&token_hash=${randomToken(rand)}&type=signup#access_token=${randomToken(
        rand,
      )}&refresh_token=${randomToken(rand)}`;
      expect(parseAuthLink(all).kind).toBe('error');

      const noError = all.replace('?error_description=x&', '?');
      expect(parseAuthLink(noError).kind).toBe('code');
    }
  });
});

// Observation recorded (unfixed code, unit suite + this property):
//   - all shapes above parse to a single branch or 'noop'; no uncaught
//     throws; error_description strictly dominates; code strictly dominates
//     token_hash/session_tokens; a code in the hash only is a no-op
//     (matching the original inline parser).
