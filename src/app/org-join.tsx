import { router } from 'expo-router';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Feedback';
import { Header, Screen } from '@/components/ui/Screen';
import { spacing } from '@/theme/tokens';
import { View } from 'react-native';

export default function OrgJoin() {
  return (
    <Screen>
      <Header title="Join an organisation" back />
      <Notice tone="info" title="Membership is by email invitation">
        Ask your organisation admin to invite your email address. Open the invitation email, then sign in or create an account using that same address. Your membership will be activated automatically.
      </Notice>
      <View style={{ marginTop: spacing.md }}>
        <Button label="Go to sign in" fullWidth onPress={() => router.replace('/account')} />
      </View>
      <AppText variant="caption" tone="muted">
        Member access is limited to your own receipts. Administrators can view all synced receipt details for their organisation.
      </AppText>
    </Screen>
  );
}
