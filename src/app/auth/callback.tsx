import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { LoadingState, Notice } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Header, Screen } from '@/components/ui/Screen';
import { useApp } from '@/state/AppState';
import { colors } from '@/theme/tokens';

export default function AuthCallback() {
  const { authError, session } = useApp();

  return (
    <Screen>
      <Header title="Confirming your account" />
      <View style={styles.hero}>
        <View style={styles.badge}>
          <Icon name="mail-unread-outline" size={28} color={colors.accent} />
        </View>
      </View>
      {authError ? (
        <>
          <Notice tone="danger" title="Could not confirm the link">{authError}</Notice>
          <Button label="Return to sign in" size="lg" fullWidth onPress={() => router.replace('/account')} />
        </>
      ) : (
        <LoadingState label={session ? 'Email confirmed. Opening your account…' : 'Completing email confirmation…'} />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingTop: 4 },
  badge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accentSoft,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
