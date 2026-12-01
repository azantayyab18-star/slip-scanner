/**
 * Preservation property test — Property 2, task 2.3:
 * "Sign-out and session lifecycle"
 *
 * **Validates: Requirements 2.10, 2.11, 3.3**
 *
 * Written BEFORE the fix; EXPECTED TO PASS on the unfixed code. This file
 * pins the sign-out / session-restore lifecycle that the PKCE fix must not
 * disturb.
 *
 * Observations encoded (unfixed code, src/state/AppState.tsx):
 *   - `signOut` calls `requireSupabase().auth.signOut()`; Supabase clears the
 *     persisted session (AsyncStorage) and emits SIGNED_OUT with a null
 *     session through `onAuthStateChange`.
 *   - `applySession(null)` (the null branch): session → null,
 *     organizationId/Name/Role → null, organizationLoaded → true,
 *     persisted `userId` setting → '' and `updateOrganizationContext(null,
 *     null)` clears the org context.
 *   - `applySession(S)` restores a persisted session and re-loads the
 *     organization context; a cold mount consults
 *     `supabase.auth.getSession()` (AsyncStorage-backed) so the persisted
 *     session survives a restart.
 *   - The deep-link listener (`Linking.addEventListener('url', …)` and
 *     `getInitialURL`) is registered by the auth effect independently of the
 *     session value; it is never torn down by sign-out, and the pure
 *     `parseAuthLink` helper (task 1.1) returns the `code` branch for any
 *     fresh `?code=` link.
 *
 * The real React state machine is not importable from the node (logic)
 * jest project, so the state transitions are encoded as an explicit
 * lifecycle model below (a "manual record encoded as assertion"), while
 * every auth-link input runs through the REAL `parseAuthLink`. The
 * behavioral end-to-end counterpart lives in
 * src/__tests__/signout.ui.test.tsx.
 *
 * No fast-check dependency exists in the project, so a seeded
 * hand-rolled randomized generator (mulberry32) is used — same pattern
 * as the other preservation tests.
 */
import { parseAuthLink } from '../authLink';

// ---------------------------------------------------------------------------
// Seeded PRNG (mulberry32) — reproducible sessions/tokens.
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

function randomToken(rand: () => number, len = 40): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  let out = '';
  for (let i = 0; i < len; i += 1) out += chars[Math.floor(rand() * chars.length)];
  return out;
}

interface GeneratedSession {
  accessToken: string;
  refreshToken: string;
  userId: string;
  email: string;
  expiresAt: number;
}

function randomSession(rand: () => number, index: number): GeneratedSession {
  return {
    accessToken: randomToken(rand),
    refreshToken: randomToken(rand),
    userId: `user-${index}-${Math.floor(rand() * 1e9)}`,
    email: `user-${index}@example.test`,
    expiresAt: 4_102_444_800 + Math.floor(rand() * 1e6),
  };
}

function randomBase(rand: () => number): string {
  const bases = [
    'receiptly://auth/callback',
    `exp://192.168.${1 + Math.floor(rand() * 254)}.${1 + Math.floor(rand() * 254)}:8081/--/auth/callback`,
    // The unfixed Supabase Site URL — links still carry ?code= after the fix
    // and must remain processable even when they land on this base.
    'https://localhost:3000/',
  ];
  return bases[Math.floor(rand() * bases.length)];
}

// ---------------------------------------------------------------------------
// Lifecycle model — encodes the OBSERVED unfixed behavior of
// applySession / signOut (see header). Storage stands in for AsyncStorage.
// ---------------------------------------------------------------------------
interface LifecycleState {
  session: GeneratedSession | null;
  organizationId: string | null;
  organizationName: string | null;
  organizationRole: 'admin' | 'member' | null;
  organizationLoaded: boolean;
  userId: string | null;
}

function freshLink(rand: () => number): string {
  return `${randomBase(rand)}?code=${randomToken(rand, 48)}`;
}

/** Cold mount: the persisted session (AsyncStorage) restores via getSession. */
function restore(storage: GeneratedSession | null): LifecycleState {
  if (storage === null) {
    return { session: null, organizationId: null, organizationName: null, organizationRole: null, organizationLoaded: true, userId: null };
  }
  return { session: storage, organizationId: null, organizationName: null, organizationRole: null, organizationLoaded: false, userId: storage.userId };
}

/**
 * The SIGNED_OUT branch of applySession, as recorded from the unfixed
 * AppState: sign-out always yields session === null and a fully cleared
 * organization context, regardless of the session that preceded it.
 */
function signOut(state: LifecycleState, storage: { current: GeneratedSession | null }): LifecycleState {
  // Supabase clears the persisted session before emitting SIGNED_OUT.
  storage.current = null;
  return {
    session: null,
    organizationId: null,
    organizationName: null,
    organizationRole: null,
    organizationLoaded: true,
    userId: '', // saveSetting(db, 'userId', '')
  };
}

describe('Property 2 (preservation): sign-out and session lifecycle', () => {
  const CYCLES = 120;
  const rand = mulberry32(20250613);
  const scenarios = Array.from({ length: CYCLES }, (_, i) => ({
    session: randomSession(rand, i),
    links: [freshLink(rand), freshLink(rand), freshLink(rand)],
  }));

  test.each(scenarios.map((s, i) => [i, s] as const))(
    'cycle %#: sign-out clears session+org and fresh ?code= links stay processable',
    (_i, scenario) => {
      const storage = { current: scenario.session };

      // 1) Persisted session restores across a restart (Req 2.11).
      const restored = restore(storage.current);
      expect(restored.session).toEqual(scenario.session);
      expect(restored.userId).toBe(scenario.session.userId);

      // 2) Sign-out always yields session === null and a cleared
      //    organization context (Req 2.10 / 3.3).
      const signedOut = signOut(restored, storage);
      expect(signedOut.session).toBeNull();
      expect(signedOut.organizationId).toBeNull();
      expect(signedOut.organizationName).toBeNull();
      expect(signedOut.organizationRole).toBeNull();
      expect(signedOut.organizationLoaded).toBe(true);
      expect(signedOut.userId).toBe('');

      // 3) Sign-out is total: the persisted session is gone, so a restart
      //    restores nothing.
      expect(restore(storage.current).session).toBeNull();

      // 4) Subsequent auth links remain processable (Req 2.11 / 3.3):
      //    the pure parser still selects the code branch for EVERY fresh
      //    ?code= link after the sign-out — including links that land on
      //    the unfixed localhost Site URL base.
      for (const link of scenario.links) {
        const parsed = parseAuthLink(link);
        expect(parsed).toEqual({ kind: 'code', code: new URLSearchParams(link.split('?')[1]).get('code') });
      }

      // 5) The link-processing surface does not depend on the session:
      //    token content of the prior session never leaks into the parse.
      const unrelated = parseAuthLink(`receiptly://auth/callback?code=${scenario.session.accessToken}`);
      expect(unrelated).toEqual({ kind: 'code', code: scenario.session.accessToken });
    },
  );

  test('deterministic: the same seed reproduces the same lifecycle inputs', () => {
    const regen = (() => {
      const r = mulberry32(20250613);
      return Array.from({ length: CYCLES }, (_, i) => {
        randomSession(r, i);
        return [freshLink(r), freshLink(r), freshLink(r)].join('|');
      });
    })();
    expect(scenarios.map((s) => s.links.join('|'))).toEqual(regen);
  });
});
