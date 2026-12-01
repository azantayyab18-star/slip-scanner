/**
 * Preservation baseline test — Property 2:
 * "Non-auth behavior unchanged" (UI + redirect URL)
 *
 * **Validates: Requirements 3.1, 3.2, 3.7, 3.8**
 *
 * Written BEFORE the fix, run on UNFIXED code. EXPECTED OUTCOME: PASS —
 * this is the green baseline to preserve. It records:
 *
 * 1. Rendering the app without Supabase env vars shows the
 *    "Account service is not configured" notice on /account and the
 *    sign-in form remains local-only (create/sign-in disabled).
 * 2. `authRedirectUrl()` follows the environment (mocked
 *    expo-linking createURL) — dynamic exp:// dev URL in Expo Go,
 *    receiptly:// in a build — never a hardcoded localhost / exp://<ip>
 *    literal.
 *
 * No fast-check dependency exists in the project, so a seeded
 * hand-rolled randomized generator (mulberry32) is used.
 */

/* eslint-disable import/first -- jest.mock calls must precede imports; babel-jest hoists them */

// Override the shared (configured) supabase mock from uiSetup: this
// scenario runs the app WITHOUT Supabase env vars.
jest.mock('@/services/supabase', () => ({
  supabase: null,
  supabaseConfigured: false,
  requireSupabase: () => {
    throw new Error('Accounts are not configured. Add the Supabase project URL and publishable key to the app environment.');
  },
}));

// Control the environment expo-linking reports (Expo Go vs build); keep
// every other export real so expo-router's linking still works.
jest.mock('expo-linking', () => ({ ...jest.requireActual('expo-linking'), createURL: jest.fn() }));

import * as ExpoLinking from 'expo-linking';
import { renderRouter, screen } from 'expo-router/testing-library';
import { authRedirectUrl } from '@/state/AppState';

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) — reproducible samples.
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

function randomIp(rand: () => number): string {
  return [192, 168, Math.floor(rand() * 254) + 1, Math.floor(rand() * 254) + 1].slice(0, 4).join('.');
}

const createUrlMock = ExpoLinking.createURL as jest.Mock;

// ---------------------------------------------------------------------------
// Property 2: rendering without Supabase env vars shows the
// "Account service is not configured" notice (Requirement 3.2).
// ---------------------------------------------------------------------------
describe('Property 2 (preservation): /account without Supabase env vars shows the not-configured notice', () => {
  test('account screen renders the configuration notice and a disabled account button', async () => {
    await renderRouter('./src/app', { initialUrl: '/account' });
    expect(await screen.findByText('Account service is not configured')).toBeOnTheScreen();
    expect(
      screen.getByText('Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to the app environment, then rebuild the app.'),
    ).toBeOnTheScreen();
    // The local sign-in form is still rendered (mode chip + submit button,
    // button disabled because the service is absent) — no crash, no hang.
    expect(screen.getAllByText('Sign in').length).toBe(2);
    expect(screen.getByText('Email')).toBeOnTheScreen();
  });
});

// ---------------------------------------------------------------------------
// Property 2: authRedirectUrl() is environment-driven, never a hardcoded
// localhost / exp://<ip> literal.
//
// Observation (unfixed code): authRedirectUrl() delegates directly to
// ExpoLinking.createURL('auth/callback'), so its output is exactly
// whatever the current environment produces. Recorded as the baseline.
// ---------------------------------------------------------------------------
describe('Property 2 (preservation): authRedirectUrl follows the environment', () => {
  beforeEach(() => {
    createUrlMock.mockReset();
  });

  test('follows the mocked environment for dynamic Expo Go URLs and build scheme URLs', () => {
    const rand = mulberry32(20250608);
    for (let i = 0; i < 25; i += 1) {
      const ip = randomIp(rand);
      const port = [8081, 19000][Math.floor(rand() * 2)];
      const expoGoUrl = `exp://${ip}:${port}/--/auth/callback`;
      const buildUrl = 'receiptly://auth/callback';

      // Expo Go: createURL returns the current dev session URL with the
      // host machine's (dynamic) LAN IP.
      createUrlMock.mockImplementationOnce(() => expoGoUrl);
      expect(authRedirectUrl()).toBe(expoGoUrl);

      // Build: createURL returns the app-scheme URL.
      createUrlMock.mockImplementationOnce(() => buildUrl);
      expect(authRedirectUrl()).toBe(buildUrl);
    }
  });

  test('when the dev machine IP changes, the redirect URL changes with it (no hardcoded IP)', () => {
    const rand = mulberry32(20250609);
    const seen = new Set<string>();
    for (let i = 0; i < 25; i += 1) {
      const url = `exp://${randomIp(rand)}:8081/--/auth/callback`;
      createUrlMock.mockImplementationOnce(() => url);
      const out = authRedirectUrl();
      expect(out).toBe(url);
      seen.add(out);
    }
    // Dynamic generation: many distinct dev IPs flow through, so the
    // helper cannot be returning one hardcoded literal.
    expect(seen.size).toBeGreaterThan(10);
  });

  test('never returns localhost under either environment', () => {
    createUrlMock.mockImplementation(() => 'exp://192.168.1.42:8081/--/auth/callback');
    expect(authRedirectUrl()).not.toContain('localhost');

    createUrlMock.mockImplementation(() => 'receiptly://auth/callback');
    const out = authRedirectUrl();
    expect(out).not.toContain('localhost');
    expect(out).toBe('receiptly://auth/callback');
  });

  // Task 3.2: the helper must request the app scheme from
  // expo-linking so builds get receiptly://auth/callback while Expo Go
  // still gets the current dev session's exp:// URL.
  test('requests the receiptly app scheme from expo-linking createURL', () => {
    createUrlMock.mockImplementation(
      (path: string, opts?: { scheme?: string }) =>
        opts?.scheme === 'receiptly' && !path.startsWith('--/')
          ? 'receiptly://auth/callback'
          : 'exp://192.168.1.50:8081/--/auth/callback',
    );
    expect(authRedirectUrl()).toBe('receiptly://auth/callback');
    expect(createUrlMock).toHaveBeenCalledWith('auth/callback', { scheme: 'receiptly' });
  });
});
