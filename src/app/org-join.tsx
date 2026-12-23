import { router } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Header, Screen } from '@/components/ui/Screen';
import { colors } from '@/theme/tokens';

export default function OrgJoin() {
  return (
    <Screen>
      <Header title="Join an organisation" back />
      <View style={styles.hero}>
        <View style={styles.badge}>
          <Icon name="mail-outline" size={28} color={colors.accent} />
        </View>
      </View>
      <Notice tone="info" title="Membership is by email invitation">
        Ask your organisation admin to invite your email address. Open the invitation email, then set a password or sign in with your existing password. Your membership will be activated automatically.
      </Notice>
      <Button label="Go to sign in" size="lg" fullWidth onPress={() => router.replace('/account')} />
      <AppText variant="caption" tone="muted" align="center">
        Member access is limited to your own receipts. Administrators can view all synced receipt details for their organisation.
      </AppText>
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
