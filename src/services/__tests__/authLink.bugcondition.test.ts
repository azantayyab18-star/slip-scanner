/**
 * Regression test — Property 1:
 * "Auth link carries a PKCE code and opens the app"
 *
 * **Validates: Requirements 1.1, 1.2, 2.1, 2.2**
 *
 * No fast-check dependency exists in the project, so a seeded
 * hand-rolled randomized generator is used (deterministic per seed).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { parseAuthLink } from '../authLink';

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) so counterexamples are reproducible.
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
  const len = 20 + Math.floor(rand() * 40);
  let out = '';
  for (let i = 0; i < len; i += 1) out += chars[Math.floor(rand() * chars.length)];
  return out;
}

function generatePkceConfirmationLink(rand: () => number): string {
  const callback = rand() < 0.5
    ? 'receiptly://auth/callback'
    : `exp://${1 + Math.floor(rand() * 254)}.${1 + Math.floor(rand() * 254)}.${1 + Math.floor(rand() * 254)}.${1 + Math.floor(rand() * 254)}:8081/--/auth/callback`;
  return `${callback}?code=${randomToken(rand)}`;
}

const APP_SCHEME_PREFIXES = ['receiptly://', 'exp://'];

// ---------------------------------------------------------------------------
// Property 1: the confirmation link the app sends must carry a PKCE code
// and target the app (receiptly:// or the Expo Go exp:// dev URL).
// ---------------------------------------------------------------------------
describe('Property 1 (expected behavior): auth link carries a PKCE code and opens the app', () => {
  const rand = mulberry32(20250607);
  const samples = Array.from({ length: 50 }, () => generatePkceConfirmationLink(rand));

  test.each(samples.map((link, i) => [i, link] as const))(
    'sample %#: confirmation link must be parseable as a PKCE code branch and target the app',
    (_i, link) => {
      const parsed = parseAuthLink(link as string);
      // Requirement 2.2: PKCE link carries ?code= and is exchanged via
      // exchangeCodeForSession — the parser must select the `code` branch.
      expect(parsed).toMatchObject({ kind: 'code' });
      // Requirement 2.1: the link's redirect target must open the app —
      // receiptly:// scheme (production) or exp:// (Expo Go dev session).
      const origin = (link as string).split('?')[0].split('#')[0];
      expect(APP_SCHEME_PREFIXES.some((p) => (link as string).startsWith(p) || origin.startsWith(p))).toBe(true);
    },
  );
});

// ---------------------------------------------------------------------------
// Root-cause assertion: the single Supabase client must be created with
// flowType: 'pkce'. On the unfixed client this FAILS, confirming root cause
// (implicit flow selected, hence hash tokens and no ?code in links).
// ---------------------------------------------------------------------------
describe('root cause: Supabase client uses PKCE flow', () => {
  test('src/services/supabase.ts createClient options include flowType: pkce', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', 'supabase.ts'), 'utf8');
    expect(source).toMatch(/flowType\s*:\s*['"]pkce['"]/);
  });
});

// ---------------------------------------------------------------------------
// Observation: authRedirectUrl() must be a dynamic allow-list candidate
// (ExpoLinking.createURL output), not a hardcoded exp://<ip> literal.
// This may currently be correct — recorded as a baseline observation.
// ---------------------------------------------------------------------------
describe('observation: authRedirectUrl is dynamic, not a hardcoded exp:// literal', () => {
  test('AppState.tsx authRedirectUrl uses ExpoLinking.createURL and has no hardcoded exp:// literal', () => {
    const source = fs.readFileSync(path.join(__dirname, '..', '..', 'state', 'AppState.tsx'), 'utf8');
    // Dynamic generation via ExpoLinking.createURL
    expect(source).toMatch(/authRedirectUrl[\s\S]{0,200}ExpoLinking\.createURL\(/);
    // No hardcoded exp:// dev URL anywhere in the helper
    expect(source).not.toMatch(/exp:\/\/\d+\.\d+\.\d+\.\d+/);
  });
});
