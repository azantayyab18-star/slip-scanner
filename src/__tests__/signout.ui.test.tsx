/**
 * Preservation UI test — Property 2, task 2.3: "Sign-out and session lifecycle"
 *
 * **Validates: Requirements 2.10, 2.11, 3.3**
 *
 * Written BEFORE the fix; EXPECTED TO PASS on the unfixed code. The real
 * AppState provider and screens run; only the Supabase client and Linking
 * are mocked (the supabase mock from src/test/uiSetup.tsx is rewired per
 * test below). The url listener fired here stands in for tapping a
 * confirmation link; Supabase's real client persists sessions to
 * AsyncStorage and restores them through getSession().
 *
 * Properties:
 *   - a persisted session restores across restart (mocked getSession
 *     stands in for the AsyncStorage-backed restore);
 *   - pressing "Sign out" always yields session === null: the app routes
 *     to the /account sign-in screen and the sign-in form shows (email,
 *     password, create-account), and no organization context remains
 *     (the signed-out settings row "Signed out"/"Individual account" is
 *     unreachable while signed out, so the cleared org context is
 *     asserted by the lifecycle model test in
 *     src/services/__tests__/signoutLifecycle.preservation.test.ts);
 *   - subsequent auth links remain processable: after EVERY sign-out, a
 *     fresh randomized ?code= deep link still reaches
 *     exchangeCodeForSession (the auth effect's Linking listener stays
 *     registered across sign-out), and the pure parseAuthLink selects
 *     the code branch for that link.
 *
 * Seeded PRNG (mulberry32) — same pattern as the other preservation tests.
 */
import { act, fireEvent, renderRouter, screen, testRouter, waitFor } from 'expo-router/testing-library';
import { Linking } from 'react-native';
import { parseAuthLink } from '@/services/authLink';
import { supabase } from '@/services/supabase';
import { markOnboarded } from '@/test/ui';

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32).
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

function randomToken(rand: () => number, len: number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  let out = '';
  for (let i = 0; i < len; i += 1) out += chars[Math.floor(rand() * chars.length)];
  return out;
}

interface CycleSession {
  session: Record<string, unknown>;
  code: string;
}

function randomCycle(rand: () => number, index: number): CycleSession {
  const userId = `user-${index}-${Math.floor(rand() * 1e9)}`;
  return {
    session: {
      access_token: randomToken(rand, 40),
      refresh_token: randomToken(rand, 40),
      token_type: 'bearer',
      expires_in: 3600,
      expires_at: 4_102_444_800,
      user: {
        id: userId,
        email: `user-${index}@example.test`,
        user_metadata: { account_type: 'organization_admin' },
      },
    },
    code: randomToken(rand, 48),
  };
}

const CYCLES = 5;

test('sign-out clears session/org and fresh confirmation links stay processable across randomized cycles', async () => {
  await markOnboarded();

  // The uiSetup mock client is an untyped stand-in; cast through unknown.
  const client = supabase as unknown as { auth: Record<string, jest.Mock>; from: jest.Mock };

  // The session Supabase would restore from AsyncStorage on a cold mount.
  const rand = mulberry32(20250614);
  const cycles = Array.from({ length: CYCLES }, (_, i) => randomCycle(rand, i));
  let persisted: Record<string, unknown> | null = cycles[0].session;
  let authCallback: ((event: string, session: Record<string, unknown> | null) => void) | null = null;

  client.auth.onAuthStateChange.mockImplementation(
    (cb: (event: string, session: Record<string, unknown> | null) => void) => {
      authCallback = cb;
      return { data: { subscription: { unsubscribe: jest.fn() } } };
    },
  );
  // Persisted-session restore (AsyncStorage → getSession on a cold mount).
  client.auth.getSession.mockImplementation(async () => ({
    data: { session: persisted },
    error: null,
  }));
  // Real client: signOut clears the persisted session and emits SIGNED_OUT.
  client.auth.signOut.mockImplementation(async () => {
    persisted = null;
    authCallback?.('SIGNED_OUT', null);
    return { error: null };
  });
  // Real client: a PKCE code exchange persists a session and emits SIGNED_IN.
  client.auth.exchangeCodeForSession.mockImplementation(async () => {
    authCallback?.('SIGNED_IN', persisted);
    return { error: null };
  });

  // Organization context after sign-in: membership + org name (loadOrganization).
  client.from.mockImplementation((table: string) => {
    const chain = {
      select() { return chain; },
      eq() { return chain; },
      is() { return chain; },
      order() { return chain; },
      maybeSingle() {
        return Promise.resolve(
          table === 'organization_members'
            ? { data: { organization_id: 'org-1', role: 'admin' }, error: null }
            : { data: null, error: null },
        );
      },
      single() {
        return Promise.resolve(
          table === 'organizations' ? { data: { name: 'Acme Ltd' }, error: null } : { data: null, error: null },
        );
      },
      upsert() { return Promise.resolve({ error: null }); },
      delete() { return chain; },
      then(onfulfilled: (value: { data: unknown[]; error: null }) => unknown) {
        return Promise.resolve({ data: [], error: null }).then(onfulfilled);
      },
    };
    return chain;
  });

  // Capture every 'url' listener so the deep link can be fired like a tap.
  const urlHandlers: ((event: { url: string }) => void)[] = [];
  jest.spyOn(Linking, 'addEventListener').mockImplementation(((
    event: string,
    handler: (event: { url: string }) => void,
  ) => {
    if (event === 'url') urlHandlers.push(handler);
    return { remove: () => {} };
  }) as never);
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);

  const fireAuthLink = (url: string) =>
    act(async () => {
      for (const handler of urlHandlers) handler({ url });
    });

  // A restored (persisted) session routes to the authenticated home; an
  // absent session routes to the sign-in screen — that routing is the
  // observable session state.
  await renderRouter('./src/app', { initialUrl: '/' });

  // Observation 1: the persisted session restores (AsyncStorage → getSession)
  // and the app lands on the authenticated home screen.
  await screen.findByText('Scan your first receipt');

  for (let i = 0; i < cycles.length; i += 1) {
    const cycle = cycles[i];

    // Sign in through a fresh confirmation link (?code=) — on the first
    // cycle this also replaces the restored session with a new one.
    persisted = cycle.session;
    const link = `receiptly://auth/callback?code=${cycle.code}`;
    // The pure parser still selects the code branch for this link.
    expect(parseAuthLink(link)).toEqual({ kind: 'code', code: cycle.code });
    await fireAuthLink(link);

    // The auth listener is still registered: the exchange ran.
    await waitFor(() => expect(client.auth.exchangeCodeForSession).toHaveBeenCalled());
    expect(client.auth.exchangeCodeForSession).toHaveBeenLastCalledWith(cycle.code);

    // The exchange established a session: the app settles on the
    // authenticated home screen (from /account the navigator replaces
    // to home once the organization context has loaded).
    await screen.findByText('Scan your first receipt');
    await act(async () => { testRouter.navigate('/settings'); });

    // Organization context loads for the signed-in user.
    await screen.findByText(`user-${i}@example.test`);
    await screen.findByText('Acme Ltd');
    expect(screen.getByText('Manage team access')).toBeOnTheScreen();

    // Press "Sign out" (the Alert mock auto-confirms the destructive action).
    client.auth.exchangeCodeForSession.mockClear();
    await act(async () => {
      fireEvent.press(screen.getByText('Sign out'));
    });

    // Observation 2: session cleared → the app routes to the sign-in
    // screen and the sign-in UI shows (org-cleared is asserted by the
    // lifecycle model test; settings is unreachable while signed out).
    await screen.findByText('Create account');
    expect(screen.getByText('Email')).toBeOnTheScreen();
    expect(screen.getByText('Password')).toBeOnTheScreen();
    expect(screen.queryByText('Acme Ltd')).toBeNull();

    // Observation 3: after this sign-out, a fresh auth link remains
    // processable — asserted at the top of the next cycle.
  }

  // Observation 4: after the last sign-out, one more randomized link still
  // processes (the listener outlives every sign-out).
  const lastLink = `https://localhost:3000/?code=${randomToken(rand, 48)}`;
  expect(parseAuthLink(lastLink).kind).toBe('code');
  await fireAuthLink(lastLink);
  await waitFor(() => expect(client.auth.exchangeCodeForSession).toHaveBeenCalled());
  expect(client.auth.getSession).toHaveBeenCalled();
});
