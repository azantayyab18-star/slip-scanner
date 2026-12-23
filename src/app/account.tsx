import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip, Field } from '@/components/ui/Controls';
import { Notice } from '@/components/ui/Feedback';
import { Screen, Header } from '@/components/ui/Screen';
import { authRedirectUrl, useApp } from '@/state/AppState';
import { formatResendFailure, resolveSignUpOutcome } from '@/services/signUpOutcome';
import { createInviteRedemption, requireSupabase, supabaseConfigured } from '@/services/supabase';
import { spacing } from '@/theme/tokens';

type AccountMode = 'sign-in' | 'sign-up';
type AccountType = 'individual' | 'organization_admin';

export default function Account() {
  const params = useLocalSearchParams();
  const email = typeof params.email === 'string' ? params.email.trim().toLowerCase() : '';
  const invite = typeof params.invite === 'string' && email ? params.invite : '';
  return <AccountForm key={JSON.stringify([email, invite])} initialEmail={email} invite={invite} />;
}

function AccountForm({ initialEmail, invite }: { initialEmail: string; invite: string }) {
  const redeem = useRef<ReturnType<typeof createInviteRedemption> | null>(null);
  const { authError, session } = useApp();
  const [mode, setMode] = useState<AccountMode>('sign-in');
  const [accountType, setAccountType] = useState<AccountType>('organization_admin');
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const requestPasswordReset = async () => {
    if (busy) return;
    setError(null);
    setMessage(null);
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }

    setBusy(true);
    try {
      const client = requireSupabase();
      const { error: resetError } = await client.auth.resetPasswordForEmail(normalizedEmail, {
        redirectTo: authRedirectUrl(),
      });
      if (resetError) throw resetError;
      setMessage('Check your email for a password reset link, then open it on this device.');
    } catch (resetFailure) {
      setError((resetFailure as Error).message || 'Could not send the password reset email.');
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (busy) return;
    setError(null);
    setMessage(null);
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setBusy(true);
    try {
      const client = requireSupabase();
      if (invite) {
        redeem.current ??= createInviteRedemption(normalizedEmail, invite);
        await redeem.current(password);
      } else if (mode === 'sign-in') {
        const { error: signInError } = await client.auth.signInWithPassword({ email: normalizedEmail, password });
        if (signInError) throw signInError;
      } else {
        const { data, error: signUpError } = await client.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            emailRedirectTo: authRedirectUrl(),
            data: { account_type: accountType },
          },
        });
        if (signUpError) throw signUpError;
        const outcome = resolveSignUpOutcome({
          email: normalizedEmail,
          session: data.session,
          error: null,
          identities: data.user?.identities,
        });
        if (outcome.kind === 'resend') {
          const { error: resendError } = await client.auth.resend({
            type: 'signup',
            email: outcome.email,
            options: { emailRedirectTo: authRedirectUrl() },
          });
          if (resendError) throw new Error(formatResendFailure(resendError));
          setMessage(
            'If this email still needs confirmation, a fresh link is on its way. If you have already confirmed it, sign in instead.',
          );
        } else if (outcome.kind === 'check-email') {
          setMessage('Check your email to confirm your account, then return to the app using the confirmation link.');
        }
      }
    } catch (submitError) {
      setError((submitError as Error).message || 'Could not complete the account request.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen keyboard>
      <Header title="Welcome to Slipora" subtitle={invite ? 'Create a password to join your organisation' : 'Sign in or create your account'} />
      {!supabaseConfigured ? (
        <Notice tone="warning" title="Account service is not configured">
          Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to the app environment, then rebuild the app.
        </Notice>
      ) : null}
      {authError ? <Notice tone="danger" title="Account setup needs attention">{authError}</Notice> : null}
      {session ? (
        <Notice tone="info" title="Signing you in">Your account is being loaded.</Notice>
      ) : (
        <>
          {!invite && <View style={styles.modeRow}>
            <Chip label="Sign in" selected={mode === 'sign-in'} onPress={() => setMode('sign-in')} />
            <Chip label="Create account" selected={mode === 'sign-up'} onPress={() => setMode('sign-up')} />
          </View>}
          <Card>
            <View style={styles.form}>
              {mode === 'sign-up' ? (
                <View style={styles.accountType}>
                  <AppText variant="label" tone="muted">Account type</AppText>
                  <View style={styles.accountTypeRow}>
                    <Chip label="Organisation admin" selected={accountType === 'organization_admin'} onPress={() => setAccountType('organization_admin')} />
                    <Chip label="Individual" selected={accountType === 'individual'} onPress={() => setAccountType('individual')} />
                  </View>
                  <AppText variant="caption" tone="muted">Team members join through an email invitation from their organisation admin.</AppText>
                </View>
              ) : null}
              <Field
                label="Email"
                editable={!invite}
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                textContentType="emailAddress"
                returnKeyType="next"
              />
              <Field
                label={invite ? 'Create password' : 'Password'}
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoCapitalize="none"
                autoComplete={invite || mode === 'sign-up' ? 'new-password' : 'current-password'}
                textContentType={invite || mode === 'sign-up' ? 'newPassword' : 'password'}
                onSubmitEditing={() => void submit()}
              />
            </View>
          </Card>
          {error ? <Notice tone="danger" title="Could not continue">{error}</Notice> : null}
          {message ? <Notice tone="success" title="Check your email">{message}</Notice> : null}
          <Button
            label={invite ? 'Set password and join' : mode === 'sign-in' ? 'Sign in' : 'Create account'}
            size="lg"
            fullWidth
            loading={busy}
            disabled={!supabaseConfigured}
            onPress={() => void submit()}
          />
          {invite ? (
            <Button label="Return to sign in" variant="ghost" disabled={busy}
              onPress={() => router.replace({ pathname: '/account', params: { email: initialEmail } })} />
          ) : mode === 'sign-in' ? (
            <Button
              label="Forgot password?"
              variant="ghost"
              loading={busy}
              disabled={!supabaseConfigured}
              onPress={() => void requestPasswordReset()}
            />
          ) : null}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  modeRow: { flexDirection: 'row', gap: spacing.sm },
  form: { gap: spacing.lg },
  accountType: { gap: spacing.sm },
  accountTypeRow: { flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' },
});
