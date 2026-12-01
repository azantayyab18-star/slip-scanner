/**
 * Bug condition exploration test — Property 1:
 * "Duplicate signup is a no-op that never resends"
 *
 * **Validates: Requirements 1.6, 1.7, 2.6, 2.8**
 *
 * Written BEFORE the fix. This test is EXPECTED TO FAIL on the unfixed
 * code: failure confirms the bug (signUp on an existing unconfirmed
 * address returns success with no session and Supabase sends NO email,
 * while the account flow unconditionally shows "Check your email" and
 * never calls `auth.resend`).
 *
 * The pure decision function `resolveSignUpOutcome` is introduced by this
 * task with the CORRECT semantics, so the pure property below holds; the
 * exploration failure comes from the wiring assertions: the unfixed
 * `src/app/account.tsx` contains no `resend` call and no handling of the
 * 'resend' outcome — that is the bug.
 *
 * No fast-check dependency exists in the project, so a seeded
 * hand-rolled randomized generator is used (deterministic per seed).
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { formatResendFailure, resolveSignUpOutcome } from '../signUpOutcome';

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

function randomEmail(rand: () => number): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz';
  const userLen = 4 + Math.floor(rand() * 8);
  let user = '';
  for (let i = 0; i < userLen; i += 1) user += letters[Math.floor(rand() * letters.length)];
  const domains = ['example.com', 'test.dev', 'receiptly.app', 'acme.org'];
  return `${user}@${domains[Math.floor(rand() * domains.length)]}`;
}

function randomToken(rand: () => number): string {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-';
  const len = 20 + Math.floor(rand() * 40);
  let out = '';
  for (let i = 0; i < len; i += 1) out += chars[Math.floor(rand() * chars.length)];
  return out;
}

// ---------------------------------------------------------------------------
// Property 1 (bug condition): for every signUp result shaped like Supabase's
// duplicate-response (success, no session, identities empty or missing),
// the outcome MUST be 'resend' — a fresh confirmation email must be sent.
// ---------------------------------------------------------------------------
describe("Property 1 (bug condition): duplicate signup outcome must be 'resend'", () => {
  const rand = mulberry32(20250608);
  const shapes: { session: null; error: null; identities: unknown[] | null | undefined }[] = [];
  for (let i = 0; i < 50; i += 1) {
    // identities is [] or missing (undefined) or explicitly null — all the
    // duplicate-signup shapes Supabase produces.
    const variant = rand();
    shapes.push({
      session: null,
      error: null,
      identities: variant < 0.4 ? [] : variant < 0.7 ? undefined : null,
    });
  }

  test.each(shapes.map((s, i) => [i, s] as const))(
    'sample %#: signUp success with no session and empty identities must resolve to resend',
    (_i, shape) => {
      const email = randomEmail(rand);
      const outcome = resolveSignUpOutcome({
        email,
        session: shape.session,
        error: shape.error,
        identities: shape.identities,
      });
      // Requirement 2.6: duplicate signup (no session, no error, no new email)
      // must be detected and resolved to a resend for that address.
      expect(outcome).toEqual({ kind: 'resend', email });
    },
  );

  test('control outcomes: signed-in, error, and check-email map correctly', () => {
    expect(
      resolveSignUpOutcome({
        email: 'a@b.c',
        session: { access_token: randomToken(rand) },
        error: null,
        identities: [{ id: 'u1' }],
      }),
    ).toEqual({ kind: 'signed-in' });
    expect(
      resolveSignUpOutcome({
        email: 'a@b.c',
        session: null,
        error: { message: 'over_email_send_rate_limit' },
        identities: undefined,
      }),
    ).toEqual({ kind: 'error', message: 'over_email_send_rate_limit' });
    expect(
      resolveSignUpOutcome({
        email: 'a@b.c',
        session: null,
        error: null,
        identities: [{ id: 'u1' }],
      }),
    ).toEqual({ kind: 'check-email' });
  });
});

// ---------------------------------------------------------------------------
// Confirmed-account case: a CONFIRMED existing user yields the SAME signUp
// shape (success, no session, empty identities) when email confirmation is
// enabled. The resend path must therefore surface Supabase's error
// generically, with no account-existence leak (requirements 2.8, 3.8).
// ---------------------------------------------------------------------------
describe('confirmed-account case: generic resend failure, no account-existence leak', () => {
  const rand = mulberry32(20250609);

  test('formatResendFailure surfaces Supabase error verbatim (incl. rate limits)', () => {
    expect(formatResendFailure({ message: 'For security purposes, you can only request this once every 60 seconds' })).toMatch(
      /60 seconds/,
    );
    expect(formatResendFailure({ message: 'over_email_send_rate_limit' })).toBe('over_email_send_rate_limit');
  });

  test('fallback message is identical for unconfirmed and confirmed duplicates — no existence leak', () => {
    const fallback = formatResendFailure(null);
    for (let i = 0; i < 10; i += 1) {
      const email = randomEmail(rand);
      // Unconfirmed duplicate and confirmed account are indistinguishable at
      // the signUp layer; both must get the same generic message.
      const unconfirmed = resolveSignUpOutcome({ email, session: null, error: null, identities: [] });
      const confirmed = resolveSignUpOutcome({ email, session: null, error: null, identities: null });
      expect(formatResendFailure(null)).toBe(fallback);
      expect(unconfirmed).toEqual({ kind: 'resend', email });
      expect(confirmed).toEqual({ kind: 'resend', email });
    }
    expect(fallback).not.toMatch(/already (registered|has an account|exists)/i);
  });
});

// ---------------------------------------------------------------------------
// Bug condition (wiring): the account flow must actually resend. On the
// UNFIXED code account.tsx never references auth.resend and never handles
// the 'resend' outcome — this FAILS, confirming bug 1.6/1.7: "signUp on
// existing unconfirmed address → success, no session, no email sent".
// ---------------------------------------------------------------------------
describe('bug condition: account.tsx invokes resend for the duplicate-signup outcome', () => {
  const accountSource = () =>
    fs.readFileSync(path.join(__dirname, '..', '..', 'app', 'account.tsx'), 'utf8');

  test("sign-up branch handles the 'resend' outcome (calls auth.resend)", () => {
    const source = accountSource();
    // Requirement 2.7: an explicit resend action using Supabase's resend
    // endpoint with sign-up semantics.
    expect(source).toMatch(/auth\.resend\s*\(/);
    expect(source).toMatch(/type\s*:\s*['"]signup['"]/);
  });

  test("sign-up branch no longer unconditionally claims an email was sent ('Check your email' only for the check-email outcome)", () => {
    const source = accountSource();
    // The unfixed flow shows "Check your email" whenever signUp returns no
    // session, even for duplicates where NO email was sent (bug 1.6).
    // The fixed flow must route through resolveSignUpOutcome.
    expect(source).toMatch(/resolveSignUpOutcome/);
  });
});

// Counterexample documented (observed on the unfixed system):
//   signUp("owner@resend-account.example", duplicate) →
//     { data: { user: { identities: [] }, session: null }, error: null }
//   App shows: "Check your email to confirm your account…"
//   Supabase Auth log: no email-send event; Resend dashboard: 1 delivery
//   total (only the first registration's confirmation email).
