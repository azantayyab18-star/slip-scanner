import { StyleSheet, View } from 'react-native';
import { useState } from 'react';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { router } from 'expo-router';
import { Field } from '@/components/ui/Controls';
import { Notice } from '@/components/ui/Feedback';
import { requireSupabase } from '@/services/supabase';
import { useApp } from '@/state/AppState';
import { colors, radius, spacing } from '@/theme/tokens';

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
    <View style={styles.container}>
      <View style={styles.header}>
        <Icon name="create" size={48} color={colors.accent} />
        <AppText variant="display" style={{ marginTop: spacing.sm, textAlign: 'center' }}>Create Organisation</AppText>
      </View>

      <Field
        label="Organisation name"
        value={name}
        onChangeText={setName}
        autoCapitalize="words"
        error={error}
        style={styles.input}
      />
      {error ? <Notice tone="danger" title="Could not create organisation">{error}</Notice> : null}

      <View style={styles.buttonGroup}>
        <Button label="Create organisation" fullWidth loading={busy} disabled={!session} onPress={() => void create()} />
      </View>

      <View style={styles.hint}>
        <AppText tone="muted" style={{ textAlign: 'center' }}>
          You will be the organisation administrator. Photos stay on each member’s device; admins can view shared receipt details.
        </AppText>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: 'rgba(250,248,244,0.9)' },
  header: { paddingHorizontal: spacing.xl, paddingBottom: spacing.lg, alignItems: 'center' },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 16 },
  buttonGroup: { paddingHorizontal: spacing.xl, marginBottom: spacing.lg },
  hint: { paddingHorizontal: spacing.xl, color: colors.inkSubtle, fontSize: 12, textAlign: 'center' },
});