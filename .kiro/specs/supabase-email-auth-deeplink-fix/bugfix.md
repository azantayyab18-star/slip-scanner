# Bugfix Requirements Document: supabase-email-auth-deeplink-fix

## Introduction

Receiply (Expo/React Native, Expo Router, tested in Expo Go on Android) uses Supabase email+password auth with email confirmation, delivered through a Resend custom SMTP relay (onboarding@resend.dev testing sender, no verified custom domain). Two defects are reported:

- **Problem A (deep linking):** The email confirmation link opens `localhost` in a browser instead of opening the Receiply app. Registration should end with Android opening the app, the auth code being exchanged (PKCE), and the user landing on the authenticated home screen, both in Expo Go development and in production builds using the `receiptly://` scheme (confirmed correct spelling; app.json already sets `"scheme": "receiptly"`).
- **Problem B (email delivery):** The first registration confirmation email arrives (with the broken localhost link), but re-registering the same address shows "Check your email" while no second email arrives. Testing was done with the Resend account owner's own email, so the Resend testing-sender restriction (onboarding@resend.dev can only deliver to the account owner's address) is confirmed NOT the cause of the missing second email; the remaining suspects are Supabase duplicate-signup behavior, Supabase email rate limits, and missing resend logic in the app.

The Supabase project's Site URL and Redirect URLs allow-list, Auth rate limits, and Auth/Resend delivery logs must be checked in the Supabase Dashboard (user has confirmed dashboard access) as part of diagnosing and verifying both problems. These are manual verification steps, not code changes.

## Bug Analysis

### Current Behavior (Defect)

1.1 WHEN a new user completes registration in the app and opens the confirmation email's link on Android THEN the system opens a `localhost` URL in the browser instead of the Receiply app, because Supabase ignores the app's `emailRedirectTo` (the redirect URL is not in the Supabase Auth Redirect URLs allow-list, and/or the client is not using the PKCE flow for which `emailRedirectTo` is applied) and falls back to the project Site URL.
1.2 WHEN the Supabase client is created without `flowType: 'pkce'` THEN the system uses the implicit auth flow, so the confirmation link carries hash tokens instead of a `code` parameter, and the PKCE code-exchange path in the app's callback handler is never exercised.
1.3 WHEN the confirmation link (or any auth link) is tapped and the app is already running THEN the system's deep-link handler does not complete the flow because the link never reaches the app (it opens localhost), and no end-to-end navigation to the authenticated home screen occurs.
1.4 WHEN the confirmation link is tapped and the app is cold-started THEN the system likewise cannot open the app or restore the session, because the link does not target the app's scheme or a whitelisted Expo Go URL.
1.5 WHEN an expired, invalid, or already-used confirmation link is opened THEN the system has no reliable path to surface a clear error and return the user to sign-in, because the link never reaches the app.
1.6 WHEN the user re-registers with an email that already has an existing (unconfirmed) Supabase user account THEN the system reports "Check your email" but no second confirmation email is sent, because Supabase's signUp returns success for an existing unconfirmed user without sending another email and the app does not call `resend`.
1.7 WHEN the user attempts to trigger a new confirmation email for an existing unconfirmed account THEN the system offers no resend action, so the only path is re-registration, which does not send an email.
1.8 WHEN Supabase's email rate limit for confirmation emails is hit by repeated signup/resend attempts THEN the system silently shows "Check your email" without indicating that delivery was rate-limited or failed.
1.9 WHEN a user requests a password reset (recovery email) THEN the system's recovery link inherits the same localhost redirect defect and cannot open the app or complete the reset.

### Expected Behavior (Correct)

2.1 WHEN a new user completes registration in the app (Expo Go development or a production build) THEN the system SHALL send a confirmation email whose link redirects to the app (Expo Go dev URL in development, `receiptly://auth/callback` in production), by generating the redirect URL without hardcoding `exp://` URLs and by whitelisting the generated URLs in the Supabase Auth Redirect URLs allow-list.
2.2 WHEN the confirmation email link is opened on Android (Expo Go or production build) THEN the system SHALL open the Receiply app at the auth callback, exchange the PKCE auth code via the Supabase client, persist the session, and navigate the user to the authenticated home screen.
2.3 WHEN the confirmation link is opened while the app is already running THEN the system SHALL process the deep link exactly once (no duplicate callback processing) and complete the PKCE exchange and navigation.
2.4 WHEN the confirmation link is opened when the app is cold-started THEN the system SHALL read the initial URL on startup, process it, complete the session exchange, and land the user on the authenticated home screen.
2.5 WHEN the confirmation link is expired, invalid, or already used THEN the system SHALL show a clear error on the auth callback screen and offer a return to sign-in plus a resend action, without crashing or silently hanging.
2.6 WHEN the user re-registers with an email that already has an existing unconfirmed account THEN the system SHALL detect the duplicate-signup situation (no session, no error, no new email) and SHALL send a fresh confirmation email via the Supabase `resend` endpoint for that address.
2.7 WHEN the user needs a new confirmation email for an unconfirmed account THEN the system SHALL provide an explicit resend action that calls Supabase `resend` with the same redirect URL semantics as sign-up, and SHALL surface rate-limit errors from Supabase instead of a generic "Check your email".
2.8 WHEN a confirmation email fails to be delivered (e.g. Resend delivery error, testing-sender restriction) THEN the system SHALL reflect the failure only through Supabase's returned error/rate-limit information; the app SHALL NOT claim the email was sent when Supabase reports otherwise.
2.9 WHEN a user requests a password reset THEN the system SHALL send a recovery email whose link opens the app via the same redirect mechanism (dev URL in Expo Go, `receiptly://` in production) and SHALL complete the recovery flow to the authenticated state.
2.10 WHEN the user logs out THEN the system SHALL clear the session and return to the sign-in flow, and subsequent confirmation/recovery links SHALL still be processable for the next sign-in.
2.11 WHEN an auth deep link is processed successfully THEN the system SHALL persist the session across app restarts (AsyncStorage) so the user remains signed in without the link.

### Unchanged Behavior (Regression Prevention)

3.1 WHEN a user signs in with a confirmed email and correct password THEN the system SHALL CONTINUE TO authenticate via `signInWithPassword` and load the account/organization context exactly as before.
3.2 WHEN the app runs without Supabase environment variables THEN the system SHALL CONTINUE TO show the "Account service is not configured" notice and run all local (non-account) features unchanged.
3.3 WHEN the user signs out THEN the system SHALL CONTINUE TO clear local org/user settings state and show the sign-in UI as before.
3.4 WHEN the existing Resend SMTP configuration in Supabase (smtp.resend.com:465, user "resend", onboarding@resend.dev sender) is functioning THEN the system SHALL CONTINUE TO use it unchanged; no SMTP provider change, no new provider, and no credentials in frontend code.
3.5 WHEN local receipt capture, parsing, storage, and sync features run THEN the system SHALL CONTINUE TO behave identically (no schema changes, no feature removal, UI preserved).
3.6 WHEN the Render backend (AI service and organization invitations via Resend) operates THEN the system SHALL CONTINUE TO work without unrelated modifications.
3.7 WHEN the confirmation link is opened on a non-Android platform or in a browser that cannot open the scheme THEN the system SHALL CONTINUE TO show Supabase's default hosted fallback behavior (Site URL), which is acceptable as a non-mobile fallback.
3.8 WHEN a user registers with an email that already has a CONFIRMED account THEN the system SHALL CONTINUE TO follow Supabase's existing duplicate-signup response (generic success message, no session) without leaking account existence.
