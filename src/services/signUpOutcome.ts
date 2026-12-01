/**
 * Pure post-signUp decision logic.
 *
 * Extracted so the account flow's handling of Supabase's `signUp` result
 * can be unit-tested without a Supabase client. The decision maps the
 * observable shape of the signUp response to what the app should do:
 *
 * - session present        → 'signed-in'   (confirmation disabled / already confirmed)
 * - error present          → 'error'       (rate limit, invalid password, network, ...)
 * - no session, no error,
 *   identities empty/missing → 'resend'    (existing UNCONFIRMED user — Supabase
 *                                           returns success without sending email;
 *                                           a fresh confirmation email must be sent)
 * - no session, no error,
 *   identities non-empty    → 'check-email' (brand-new user, email was just sent)
 *
 * Note: for a CONFIRMED existing account the response shape is identical to
 * the unconfirmed-duplicate shape (success, no session, empty identities)
 * when email confirmation is enabled. The resend path therefore must surface
 * Supabase's error generically (see `formatResendFailure`) without leaking
 * account existence — per requirement 3.8.
 */

export type SignUpOutcome =
  | { kind: 'signed-in' }
  | { kind: 'check-email' }
  | { kind: 'resend'; email: string }
  | { kind: 'error'; message: string };

export interface SignUpResultShape {
  email: string;
  session: unknown | null;
  error: { message: string } | null;
  /** `data.user?.identities` from Supabase; empty array or missing on duplicates. */
  identities: unknown[] | null | undefined;
}

export function resolveSignUpOutcome(result: SignUpResultShape): SignUpOutcome {
  if (result.error) {
    return { kind: 'error', message: result.error.message };
  }
  if (result.session) {
    return { kind: 'signed-in' };
  }
  const identities = result.identities ?? [];
  if (identities.length === 0) {
    // Existing user (unconfirmed — or confirmed, indistinguishable here).
    // Supabase returned success without a session and WITHOUT sending an
    // email; the app must trigger a resend rather than claiming an email
    // was sent. Requirement 2.6 / 2.7.
    return { kind: 'resend', email: result.email };
  }
  // Brand-new user: Supabase just sent the confirmation email.
  return { kind: 'check-email' };
}

/**
 * Generic resend-failure message. Used for BOTH the unconfirmed-duplicate
 * case and the confirmed-account case (which yields the same signUp shape),
 * so no account-existence information leaks. Requirement 3.8 / 2.8.
 */
export function formatResendFailure(signUpError: { message: string } | null): string {
  if (signUpError) {
    // Surface Supabase's own error verbatim (rate limit, delivery failure, ...)
    return signUpError.message;
  }
  return 'We could not send a confirmation email. If you already have an account, please sign in instead.';
}
