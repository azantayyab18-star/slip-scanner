import { StyleSheet, View } from 'react-native';
import { useState } from 'react';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { Field } from '@/components/ui/Controls';
import { Notice } from '@/components/ui/Feedback';
import { Screen } from '@/components/ui/Screen';
import { requireSupabase } from '@/services/supabase';
import { useApp } from '@/state/AppState';
import { colors, spacing } from '@/theme/tokens';

export default function OrgCreate() {
  const { session, settings, updateOrganizationContext } = useApp();
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const create = async () => {
    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setError('Enter an organisation name with at least 2 characters.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { data: organizationId, error: createError } = await requireSupabase().rpc('create_organization', {
        org_name: cleanName,
      });
      if (createError) throw createError;
      if (!organizationId) throw new Error('The organization was not created. Please try again.');
      await updateOrganizationContext(organizationId, 'admin', cleanName, session?.user.id);
      router.replace(settings.receiptSyncConsent === 'pending' ? '/sync-local' : '/');
    } catch (createError) {
      setError((createError as Error).message || 'Could not create the organization.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen keyboard>
      <View style={styles.header}>
        <View style={styles.badge}>
          <Icon name="create" size={32} color={colors.accent} />
        </View>
        <AppText variant="display" style={{ marginTop: spacing.md, textAlign: 'center' }}>Create Organisation</AppText>
      </View>

      <Card>
        <View style={styles.form}>
          <Field
            label="Organisation name"
            value={name}
            onChangeText={setName}
            autoCapitalize="words"
            error={error}
          />
          {error ? <Notice tone="danger" title="Could not create organisation">{error}</Notice> : null}
        </View>
      </Card>

      <Button label="Create organisation" size="lg" fullWidth loading={busy} disabled={!session} onPress={() => void create()} />

      <AppText tone="muted" align="center">
        You will be the organisation administrator. Photos stay on each member’s device; admins can view shared receipt details.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { paddingTop: spacing.xl, paddingBottom: spacing.md, alignItems: 'center' },
  badge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: colors.accentSoft,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  form: { gap: spacing.md },
});