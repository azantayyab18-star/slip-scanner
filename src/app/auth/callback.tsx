import { router } from 'expo-router';
import { Button } from '@/components/ui/Button';
import { LoadingState, Notice } from '@/components/ui/Feedback';
import { Header, Screen } from '@/components/ui/Screen';
import { useApp } from '@/state/AppState';

export default function AuthCallback() {
  const { authError, session } = useApp();

  return (
    <Screen>
      <Header title="Confirming your account" />
      {authError ? (
        <>
          <Notice tone="danger" title="Could not confirm the link">{authError}</Notice>
          <Button label="Return to sign in" fullWidth onPress={() => router.replace('/account')} />
        </>
      ) : (
        <LoadingState label={session ? 'Email confirmed. Opening your account…' : 'Completing email confirmation…'} />
      )}
    </Screen>
  );
}
