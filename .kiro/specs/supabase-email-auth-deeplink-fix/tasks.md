# Implementation Plan

## Overview

Fix the Supabase email-auth flow: enable PKCE on the single Supabase client, generate dynamic allow-listed email redirect URLs for Expo Go and the production `receiptly://` scheme, complete and deduplicate the deep-link callback exchange, detect duplicate registrations and resend confirmation emails, add password-reset redirect handling, apply Supabase Dashboard configuration, and verify with lint, typecheck, and the existing test suites. No new dependencies, no schema changes, Render backend untouched.

## Tasks

- [x] 1. Write bug condition exploration tests (BEFORE implementing the fix)

  - [x] 1.1 Extract a pure, testable auth-link parser
    - Move the URL parsing logic out of `handleAuthCallback` (`src/state/AppState.tsx`, lines 195-238) into a pure helper, e.g. `parseAuthLink(url): { kind: 'code', code } | { kind: 'token_hash', tokenHash, type } | { kind: 'session_tokens', accessToken, refreshToken } | { kind: 'error', message } | { kind: 'noop' }`, in `src/domain/` or `src/services/authLink.ts` (no RN Linking import).
    - Keep behavior identical to the current inline parsing: query params before `#`, hash params after `#`, `error_description` wins, `code` preferred, then `token_hash`+`type`, then `access_token`+`refresh_token`.
    - This extraction is a prerequisite for both exploration and preservation tests; it must not change any routing decision of the current parser.
    - _Requirements: 2.2, 2.5_

  - [x] 1.2 **Property 1: Bug Condition** - Auth link carries a PKCE code and opens the app
    - **IMPORTANT**: Write this property-based test BEFORE implementing the fix
    - **GOAL**: Surface counterexamples that demonstrate the bug exists
    - **Scoped PBT Approach**: Scope the property to the concrete failing case(s): the auth-link shape produced by the current client.
    - Assert: for generated confirmation-link URLs shaped like the current implicit-flow output (hash tokens, redirect to the Site URL `http://localhost:3000`), `parseAuthLink` yields NO `code` branch and the redirect target is not `receiptly://auth/callback` nor an `exp://` Expo Go dev URL — i.e. the PKCE expectation fails.
    - Assert against the unfixed client config: `supabase.ts` createClient options contain no `flowType: 'pkce'` (inspect via a unit test that reads the client's `flowType` or via source assertion in the test) — expected FAIL/confirms root cause.
    - Assert `authRedirectUrl()` output is allow-list candidate (dynamic), not a hardcoded `exp://<ip>` literal.
    - Run tests on UNFIXED code
    - **EXPECTED OUTCOME**: Test FAILS (confirms the bug exists: no `code` param, localhost redirect)
    - Document counterexamples found (e.g. "confirmation link = `http://localhost:3000/#access_token=...`, no `?code=`")
    - _Requirements: 1.1, 1.2, 2.1, 2.2_

  - [x] 1.3 **Property 1: Bug Condition** - Duplicate signup is a no-op that never resends
    - Extract the post-signUp decision into a pure function, e.g. `resolveSignUpOutcome({ session, error, identities })` returning `'signed-in' | 'check-email' | 'resend' | 'error'`, in `src/services/authLink.ts` or a new `src/services/signUpOutcome.ts`.
    - Write a property-based test: for all signUp results with `session: null`, `error: null`, `identities: []`, the outcome MUST be `'resend'` (a fresh confirmation email must be sent). On UNFIXED code there is no such decision function / the account flow always shows "Check your email" — the test fails, confirming bug 1.6/1.7.
    - Include the confirmed-account case (`identities: []` for a CONFIRMED user yields the same shape) and assert the resend path surfaces Supabase's error generically (no account-existence leak).
    - **EXPECTED OUTCOME**: Test FAILS on unfixed code (no resend path exists)
    - Document counterexamples: "signUp on existing unconfirmed address → success, no session, no email sent (Supabase Auth log empty, Resend dashboard shows 1 delivery total)"
    - _Requirements: 1.6, 1.7, 2.6, 2.8_

- [ ] 2. Write preservation property tests (BEFORE implementing the fix)

  - [x] 2.1 **Property 2: Preservation** - Non-auth behavior unchanged
    - **IMPORTANT**: Follow observation-first methodology
    - Observe on UNFIXED code: all existing logic tests (`src/domain/__tests__`, `src/db/__tests__`) pass; run `npx jest --selectProject logic` (or `npx jest --run`) and record the green baseline.
    - Observe on UNFIXED code: UI tests (`src/__tests__`) pass — run the `ui` jest project.
    - Property: for arbitrary receipt payloads, money values, and stats inputs, domain outputs (parsing, money formatting, stats) are identical — the existing suites are the preservation net; they must stay green after the fix.
    - Property: rendering `/account` without Supabase env vars shows the "Account service is not configured" notice (assert via a UI test snapshot of the unfixed behavior).
    - Property: `authRedirectUrl()` never returns a `localhost` or hardcoded-IP `exp://` literal under mocked Expo Go and build environments (write after observing actual unfixed output — it may currently be correct; record it as the baseline).
    - Run tests on UNFIXED code
    - **EXPECTED OUTCOME**: Tests PASS (baseline behavior to preserve)
    - _Requirements: 3.1, 3.2, 3.5, 3.7, 3.8_

  - [x] 2.2 **Property 2: Preservation** - Callback parser handles all link shapes without throwing
    - Observation-first: run `parseAuthLink` (from 1.1) on unfixed inputs — `?code=` links, `?token_hash&type=` links, hash-token links, `error_description` links, garbage strings — record the branch each takes.
    - Property-based test: generate random URLs of these shapes (with random base schemes: `receiptly://`, `exp://ip:8081/--/`, `https://localhost:3000/`) and assert the parser always selects a single correct branch or a typed error, never throws uncaught.
    - Run on UNFIXED code — expected PASS (this is preserved behavior, the parser already handles the shapes; only the inputs reaching it change after the fix).
    - _Requirements: 2.3, 2.5_

  - [x] 2.3 **Property 2: Preservation** - Sign-out and session lifecycle
    - Observe on UNFIXED code: `signOut` clears the session, org/user state resets, sign-in UI shows (UI-test or manual record).
    - Observe: persisted session restores across restart via AsyncStorage.
    - Property: sign-out always yields `session === null` and organization context cleared; subsequent auth links remain processable.
    - Implemented in `src/services/__tests__/signoutLifecycle.preservation.test.ts` (seeded PRNG lifecycle model + real parseAuthLink, 121 tests) and `src/__tests__/signout.ui.test.tsx` (real AppState/screens with mocked supabase client + Linking url listeners; persisted-session restore, sign-out routing to /account sign-in UI, randomized ?code= links reaching exchangeCodeForSession after every sign-out). All pass on unfixed code.
    - _Requirements: 2.10, 2.11, 3.3_

- [ ] 3. Fix for auth deep linking and duplicate-registration resend

  - [x] 3.1 Enable PKCE on the single Supabase client
    - In `src/services/supabase.ts`, add `flowType: 'pkce'` to the `auth` options of `createClient` (around lines 82-88).
    - Keep `storage: AsyncStorage`, `autoRefreshToken: true`, `persistSession: true`, `detectSessionInUrl: false` unchanged; keep the `react-native-url-polyfill/auto` import (required for `URLSearchParams`/`URL` on RN).
    - Do NOT create a second client; no other options change.
    - _Bug_Condition: isBugCondition(input) where kind='signupEmail'/'recoveryEmail' and NOT pkceFlowEnabled(clientConfig)_
    - _Expected_Behavior: confirmation/recovery links carry `?code=`; `exchangeCodeForSession` is the live path_
    - _Preservation: signInWithPassword, not-configured notice, session persistence, sign-out unchanged_
    - _Requirements: 1.2, 2.2, 2.11, 3.1, 3.2_

  - [x] 3.2 Make the email redirect dynamic and scheme-aware
    - Rework `authRedirectUrl()` in `src/state/AppState.tsx` (lines 345-347) to return `ExpoLinking.createURL('auth/callback', { scheme: 'receiptly' })`.
    - Inside Expo Go this yields the current dev session's `exp://<lan-ip>:8081/--/auth/callback`; in a build it yields `receiptly://auth/callback`. No hardcoded `exp://` strings anywhere.
    - Unit-test (mocked environment): Expo Go → `exp://...` dev URL; build → `receiptly://auth/callback`; never `localhost`, never a hardcoded IP.
    - _Bug_Condition: isBugCondition where NOT redirectAllowListed(emailRedirectTo, allowList)_
    - _Expected_Behavior: redirect resolves to app-openable URL per platform (Req 2.1)_
    - _Requirements: 1.1, 2.1, 2.9_

  - [ ] 3.3 Pass emailRedirectTo to every auth email call
    - `src/app/account.tsx`: signUp already passes `emailRedirectTo: authRedirectUrl()` — verify it uses the updated helper; keep `data: { account_type }`.
    - Add `resetPasswordForEmail(email, { redirectTo: authRedirectUrl() })` behind a "Forgot password?" action in sign-in mode, with a "Check your email" notice and busy/error handling.
    - Ensure any `signInWithOtp`/recovery/`resend` call sites (new ones from 3.5/3.6) all use `authRedirectUrl()`.
    - _Bug_Condition: recoveryEmail with non-allow-listed redirect_
    - _Expected_Behavior: recovery link opens the app (Req 2.9)_
    - _Preservation: sign-in flow UI otherwise unchanged_
    - _Requirements: 2.1, 2.9_

  - [ ] 3.4 Deduplicate and complete callback processing in AppState
    - In the auth effect (`src/state/AppState.tsx`, lines 195-238), add a `lastHandledUrl` guard (and a short-lived `Set` of processed URLs) inside the effect closure so both the `url` event listener and `getInitialURL` process each link exactly once (Android cold-start double-fire).
    - Route `handleAuthCallback` through the pure `parseAuthLink` helper from 1.1: `code` → `exchangeCodeForSession`; `token_hash` → `verifyOtp` (signup/invite/magiclink/recovery/email_change/email); session tokens → `setSession`; error branch → set `authError`.
    - After a successful exchange with no error, clear `authError` and navigate to the authenticated home (`router.replace('/')` via expo-router) when no session-blocking error occurred.
    - On failure, set `authError` so `/auth/callback` renders the error state; do not navigate.
    - _Bug_Condition: link reaches app but is processed twice / fails without surfacing_
    - _Expected_Behavior: exchange exactly once, session persisted, home navigation (Req 2.2, 2.3, 2.4, 2.11)_
    - _Preservation: session restore and sign-out lifecycle (Req 2.10, 3.3)_
    - _Requirements: 1.3, 1.4, 1.5, 2.2, 2.3, 2.4, 2.5, 2.10, 2.11_

  - [ ] 3.5 Add resend + return-to-sign-in UX to the auth callback screen
    - In `src/app/auth/callback.tsx`: keep the error `Notice` and "Return to sign in" button; add an email capture field (or accept the pending email via lightweight state/route param) and a "Resend confirmation email" button calling `requireSupabase().auth.resend({ email, type: 'signup', options: { emailRedirectTo: authRedirectUrl() } })`.
    - Surface resend errors, including rate limits (HTTP 429 / `over_email_send_rate_limit` / "once every 60 seconds"), in a `Notice` — map them to a clear rate-limit message, never a generic "Check your email".
    - Preserve the existing visual structure (Screen, Header, Notice, Button).
    - _Bug_Condition: expired/invalid/already-used link with no resend path_
    - _Expected_Behavior: clear error + resend action + return to sign-in (Req 2.5, 2.7)_
    - _Requirements: 1.5, 1.7, 2.5, 2.7, 2.8_

  - [ ] 3.6 Detect duplicate signup and resend in account.tsx
    - In `src/app/account.tsx` submit (sign-up branch, lines 45-56): when `signUp` returns no error and no session, inspect `data.user?.identities`; empty/missing identities indicates an existing (unconfirmed) user.
    - Use `resolveSignUpOutcome` (from 1.3): `'resend'` → call `requireSupabase().auth.resend({ email: normalizedEmail, type: 'signup', options: { emailRedirectTo: authRedirectUrl() } })`; on success show "We sent a new confirmation email to <address>"; on error (incl. 429) show the error.
    - `'check-email'` (new user) → keep the current message.
    - For an existing CONFIRMED account: the resend error is surfaced generically (asks the user to sign in) — no account-existence leak.
    - _Bug_Condition: isBugCondition where kind='signUpRequest' and unconfirmedUserExists(email) and NOT resendInvoked(email)_
    - _Expected_Behavior: resend actually sent or error surfaced (Req 2.6, 2.7, 2.8)_
    - _Preservation: confirmed-duplicate signup response unchanged (Req 3.8)_
    - _Requirements: 1.6, 1.7, 1.8, 2.6, 2.7, 2.8, 3.8_

  - [ ] 3.7 **Property 1: Expected Behavior** - Verify exploration tests now pass
    - **IMPORTANT**: Re-run the SAME tests from task 1 — do NOT write new tests.
    - Re-run 1.2: the client now exposes `flowType: 'pkce'`; property for code-based links now holds (parser selects the `code` branch for `?code=` links; `authRedirectUrl()` is dynamic).
    - **EXPECTED OUTCOME**: Tests PASS (confirms the bug is fixed at the unit level)
    - _Requirements: 2.1, 2.2_

  - [ ] 3.8 **Property 2: Preservation** - Verify preservation tests still pass
    - **IMPORTANT**: Re-run the SAME tests from task 2 — do NOT write new tests.
    - Re-run 2.1-2.3: logic + UI suites green, parser property green, redirect property green, not-configured notice green, sign-out property green.
    - Run full test suite: `npx jest --run` (both jest projects).
    - **EXPECTED OUTCOME**: All tests PASS (no regressions)
    - _Requirements: 3.1-3.8, 2.10, 2.11_

- [ ] 4. Supabase Dashboard configuration (manual, no code)

  - [ ] 4.1 Configure Site URL and Redirect URLs allow-list
    - Authentication → URL Configuration: set Site URL (production HTTPS placeholder or keep localhost for dev only).
    - Add Redirect URLs: `receiptly://auth/callback`, `receiptly://account`, the current Expo Go dev URL `exp://<lan-ip>:8081/--/auth/callback` (regenerate when the dev machine's IP changes; exact URLs required for custom schemes).
    - Note: the dev exp URL must be re-added per network change.
    - _Requirements: 1.1, 2.1, 2.9_

  - [ ] 4.2 Review rate limits and auth logs
    - Authentication → Rate Limits: review email-sending frequency / resend limits; confirm the observed 429 behavior matches the missing-second-email symptom.
    - Logs → Auth and the Resend dashboard delivery logs: verify the first confirmation email's delivery record and the absence of a second send on re-registration (confirms the duplicate-signup root cause).
    - Keep the Resend SMTP relay (smtp.resend.com:465, onboarding@resend.dev sender) unchanged; no credentials in frontend code.
    - _Requirements: 1.6, 1.8, 2.8, 3.4_

- [ ] 5. Checkpoint - automated checks

  - [ ] 5.1 Lint and typecheck
    - Run `npx expo lint` — zero errors.
    - Run `npx tsc --noEmit` — zero errors.
    - Run `npx jest --run` — all tests pass.
    - _Requirements: all_

  - [ ] 5.2 Confirm no new dependencies or schema changes
    - Verify `package.json` unchanged (no new dependencies; `expo-linking`, `react-native-url-polyfill`, `@supabase/supabase-js` already present).
    - Verify `src/db/schema.ts` untouched; `server/` (Render backend) untouched; single Supabase client in `src/services/supabase.ts`.
    - _Requirements: 3.4, 3.5, 3.6_

- [ ] 6. Manual acceptance verification (device-dependent — record results, do not claim passes without running)

  - [ ] 6.1 Expo Go: new registration end-to-end
    - Register a new user in Expo Go → confirmation email arrives → link resolves to `exp://<lan-ip>:8081/--/auth/callback` → tapping it opens the app in Expo Go → PKCE exchange → session persisted → authenticated home screen.
    - _Requirements: 2.1, 2.2, 2.11_

  - [ ] 6.2 Expo Go: cold-start link
    - Kill the app, tap the confirmation link → `getInitialURL` path completes the exchange exactly once (no duplicate processing).
    - _Requirements: 2.4, 2.3_

  - [ ] 6.3 Expo Go: running-app link
    - With the app open, tap the link → `url` event completes the exchange; no duplicate `exchangeCodeForSession` call.
    - _Requirements: 2.3_

  - [ ] 6.4 Expo Go: expired/invalid/already-used link
    - Open an expired or already-used link → error notice on `/auth/callback` with "Return to sign in" and "Resend confirmation email"; resend works or shows the rate-limit error.
    - _Requirements: 2.5, 2.7_

  - [ ] 6.5 Expo Go: duplicate registration → resend
    - Re-register an unconfirmed address → new confirmation email arrives with an app-targeted link; a rate-limited resend shows the error notice (not "Check your email").
    - _Requirements: 2.6, 2.8_

  - [ ] 6.6 Expo Go: password reset
    - "Forgot password?" → recovery email → link opens the app → `verifyOtp` recovery → signed-in state; subsequent sign-in with the new password works.
    - _Requirements: 2.9_

  - [ ] 6.7 Expo Go: logout lifecycle
    - Sign out → session cleared, sign-in UI shown → a subsequent confirmation link still processes for the next sign-in; restart the app → persisted session restores without a link.
    - _Requirements: 2.10, 2.11, 3.3_

  - [ ] 6.8 Expo Go: preservation checks on device
    - Confirmed-account sign-in works; without Supabase env vars the "Account service is not configured" notice shows and local features (scan, parse, history, reports, settings) work unchanged; desktop-browser link falls back to Site URL.
    - _Requirements: 3.1, 3.2, 3.7_

  - [ ] 6.9 Production build: deep link via receiptly://
    - Build a production Android build (EAS or `expo run:android --variant release`) → register → link resolves to `receiptly://auth/callback` → app opens → exchange → home screen.
    - _Requirements: 2.1, 2.2 (production)_

  - [ ] 6.10 Dashboard verification of delivery
    - Supabase Auth logs + Resend dashboard show the expected sends: one email per new signup, one per successful resend, none swallowed; rate limits visible when hit.
    - _Requirements: 2.6, 2.8_

## Notes

- Exploration (task 1) and preservation (task 2) tests are standalone tasks placed before the fix; they run on UNFIXED code first — exploration tests are expected to FAIL (confirming the bug), preservation tests are expected to PASS (baseline).
- Tasks 3.7/3.8 re-run the SAME tests from tasks 1 and 2; no new tests are written there.
- Tasks 6.x are device- and dashboard-dependent manual acceptance steps; record actual outcomes — do not mark them complete without running them.
- Constraints honored: no new dependencies (`expo-linking`, `react-native-url-polyfill`, `@supabase/supabase-js` v2.119.2 already installed), no database schema changes, single Supabase client, no secrets in frontend code, Render backend (`server/`) untouched, UI and architecture preserved.
- The Expo Go dev redirect URL (`exp://<lan-ip>:8081/--/auth/callback`) changes with the host machine's IP and must be regenerated/re-added to the Supabase Redirect URLs allow-list per network.
