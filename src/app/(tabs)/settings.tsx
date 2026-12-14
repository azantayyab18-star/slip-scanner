import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, StyleSheet, Switch, View } from 'react-native';
import { AppText } from '@/components/ui/AppText';
import { Card } from '@/components/ui/Card';
import { Chip, Divider, ListRow } from '@/components/ui/Controls';
import { Notice } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Header, Screen, SectionTitle } from '@/components/ui/Screen';
import { AI_AVAILABLE, APP_CONFIG, CURRENCIES, REGIONS } from '@/config/app';
import { countReceipts, deleteAllReceipts, listReceipts } from '@/db/receipts';
import { exportReceiptsCsv } from '@/services/export';
import { deleteAllReceiptImages } from '@/services/images';
import { exportLastOcrLines, isOcrAvailable } from '@/services/ocr';
import { useApp } from '@/state/AppState';
import { colors, spacing } from '@/theme/tokens';

export default function Settings() {
  const {
    db,
    settings,
    updateSetting,
    notifyDataChanged,
    dataVersion,
    session,
    userEmail,
    organizationId,
    organizationName,
    organizationRole,
    authError,
    syncError,
    syncReceipts,
    signOut,
    deleteAccount,
  } = useApp();
  const [count, setCount] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  useEffect(() => {
    countReceipts(db, session?.user.id).then(setCount).catch(() => setCount(null));
  }, [db, dataVersion, session?.user.id]);

  const doExport = async () => {
    setExporting(true);
    try {
      const rows = await listReceipts(
        db,
        session ? { ownerUserId: session.user.id } : {},
      );
      if (!rows.length) {
        Alert.alert('Nothing to export', 'Save a receipt first.');
        return;
      }
      await exportReceiptsCsv(rows);
    } catch (e) {
      Alert.alert('Export failed', (e as Error).message);
    } finally {
      setExporting(false);
    }
  };

  const retrySync = async () => {
    try {
      await syncReceipts();
    } catch (error) {
      Alert.alert('Receipt sync failed', (error as Error).message);
    }
  };

  const exportOcrGeometry = async () => {
    try {
      const uri = await exportLastOcrLines();
      Alert.alert('Raw OCR lines exported', uri);
    } catch (error) {
      Alert.alert('Could not export OCR lines', (error as Error).message);
    }
  };

  const wipe = () =>
    Alert.alert('Delete all receipts?', `This permanently deletes ${count ?? 'all'} receipts and their photos from this device. It cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete everything',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAllReceipts(db);
            await deleteAllReceiptImages();
            notifyDataChanged();
          } catch (e) {
            Alert.alert('Could not delete', (e as Error).message);
          }
        },
      },
    ]);

  const confirmDeleteAccount = () => {
    if (deletingAccount) return;
    Alert.alert(
      'Delete your account?',
      'This permanently deletes your Slipora account and the receipt details synced to our servers. If you created an organisation, it will be deleted and its members removed. Receipts saved on this device stay on this device. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete account',
          style: 'destructive',
          onPress: () => {
            setDeletingAccount(true);
            void deleteAccount()
              .catch((error: Error) => Alert.alert('Could not delete account', error.message))
              .finally(() => setDeletingAccount(false));
          },
        },
      ],
    );
  };

  return (
    <Screen keyboard>
      <Header title="Settings" back />

      <SectionTitle title="Account" />
      <Card padded={false}>
        <ListRow icon="person-outline" title={userEmail ?? 'Signed out'} detail={organizationName ?? 'Individual account'} />
        {organizationId && organizationRole === 'admin' ? (
          <>
            <Divider />
            <ListRow icon="people-outline" title="Manage team access" onPress={() => router.push('/org-members')} />
            <Divider />
            <ListRow icon="receipt-outline" title="View team receipts" onPress={() => router.push('/org-receipts')} />
          </>
        ) : null}
        {!organizationId ? (
          <>
            <Divider />
            <ListRow icon="business-outline" title="Create an organisation" onPress={() => router.push('/org-create')} />
          </>
        ) : null}
        <Divider />
        <ListRow
          icon="sync-outline"
          title="Sync receipt details now"
          detail={syncError ? 'Sync needs attention' : 'Photos and OCR text stay on this device'}
          onPress={() => void retrySync()}
        />
        <Divider />
        <ListRow
          icon="log-out-outline"
          title="Sign out"
          destructive
          onPress={() => {
            Alert.alert('Sign out?', 'Your locally saved receipts will remain on this device.', [
              { text: 'Cancel', style: 'cancel' },
              {
                text: 'Sign out',
                style: 'destructive',
                onPress: () => void signOut().catch((error: Error) => Alert.alert('Could not sign out', error.message)),
              },
            ]);
          }}
        />
        <Divider />
        <ListRow
          icon="trash-outline"
          title={deletingAccount ? 'Deleting account…' : 'Delete account'}
          detail="Permanently delete your account and synced data"
          destructive
          onPress={deletingAccount ? undefined : confirmDeleteAccount}
        />
      </Card>
      {syncError ? (
        <Notice tone="danger" title="Receipt sync failed">
          {syncError}
        </Notice>
      ) : null}
      {authError ? (
        <Notice tone="danger" title="Organization access needs attention">
          {authError}
        </Notice>
      ) : null}

      <SectionTitle title="Preferences" />
      <Card>
        <View style={{ gap: spacing.lg }}>
          <View style={{ gap: spacing.sm }}>
            <AppText variant="label" tone="muted">
              Default currency
            </AppText>
            <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
              {CURRENCIES.map((c) => (
                <Chip key={c.code} label={`${c.symbol} ${c.code}`} selected={settings.currency === c.code} onPress={() => updateSetting('currency', c.code)} />
              ))}
            </View>
            <AppText variant="caption" tone="subtle">
              Used when a receipt does not show its currency, and for totals on the dashboard.
            </AppText>
          </View>
          <Divider />
          <View style={{ gap: spacing.sm }}>
            <AppText variant="label" tone="muted">
              Region
            </AppText>
            <View style={{ flexDirection: 'row', gap: spacing.sm, flexWrap: 'wrap' }}>
              {REGIONS.map((r) => (
                <Chip key={r.code} label={r.label} selected={settings.region === r.code} onPress={() => updateSetting('region', r.code)} />
              ))}
            </View>
            <AppText variant="caption" tone="subtle">
              Sets the VAT rates used to check receipts and offered for estimates.
            </AppText>
          </View>
        </View>
      </Card>

      {AI_AVAILABLE ? (
        <>
          <SectionTitle title="AI assistance" />
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
              <View style={styles.aiIcon}>
                <Icon name="sparkles-outline" size={18} color={colors.accentInk} />
              </View>
              <View style={{ flex: 1 }}>
                <AppText variant="bodyStrong">Use AI when scanning is unclear</AppText>
                <AppText variant="caption" tone="muted">
                  Sends only the recognised text (never the photo). Amounts suggested by AI are kept only if they appear on the receipt.
                </AppText>
              </View>
              <Switch
                value={settings.aiEnabled}
                onValueChange={(v) => updateSetting('aiEnabled', v)}
                trackColor={{ true: colors.accent, false: colors.borderStrong }}
                thumbColor={colors.surface}
                accessibilityLabel="Use AI assistance"
              />
            </View>
          </Card>
        </>
      ) : null}

      <SectionTitle title="Your data" />
      <Card padded={false}>
        <ListRow icon="albums-outline" title="Saved receipts" value={count === null ? '…' : String(count)} />
        <Divider />
        <ListRow icon="download-outline" title={exporting ? 'Preparing export…' : 'Export as CSV'} detail="Date, merchant, totals and VAT status" onPress={exporting ? undefined : doExport} />
        <Divider />
        <ListRow icon="trash-outline" title="Delete all receipts" detail="Removes every receipt and photo" destructive onPress={wipe} />
      </Card>

      <SectionTitle title="Privacy" />
      <Card tone="sunken">
        <View style={{ gap: spacing.md }}>
          <AppText variant="label">• Receipt photos and raw OCR text stay only on this device.</AppText>
          <AppText variant="label">• If you choose to sync, structured receipt details are stored securely in your account.</AppText>
          <AppText variant="label">• Members see their own synced receipts; organisation admins can see all synced receipts in their organisation.</AppText>
          <AppText variant="label">• Text recognition (Google ML Kit) runs on your phone and works offline.</AppText>
          <AppText variant="label">• When AI assistance is on, only recognised text is sent for unclear scans. Photos are never sent.</AppText>
          <AppText variant="label">• Uninstalling the app deletes locally stored photos and receipts. Export a CSV first if you need a copy.</AppText>
        </View>
      </Card>

      {!isOcrAvailable() ? (
        <Notice tone="warning" title="Text recognition unavailable">
          This build does not include Google ML Kit (for example, Expo Go). Install a development build to scan receipts (see README).
        </Notice>
      ) : null}

      <SectionTitle title="About" />
      <Card padded={false}>
        <ListRow icon="information-circle-outline" title={APP_CONFIG.name} value={`v${Constants.expoConfig?.version ?? '1.0.0'}`} />
        <Divider />
        <ListRow icon="play-circle-outline" title="Show introduction again" onPress={async () => {
          await updateSetting('onboardingComplete', false);
          router.replace('/onboarding');
        }} />
        {__DEV__ ? (
          <>
            <Divider />
            <ListRow
              icon="bug-outline"
              title="Export last raw OCR lines"
              detail="Development only · ML Kit text, frames and corner points"
              onPress={() => void exportOcrGeometry()}
            />
          </>
        ) : null}
      </Card>
      <AppText variant="caption" tone="subtle">
        {APP_CONFIG.name} helps you keep track of VAT shown on receipts. It is not tax advice: check figures against the original receipt before using them in a tax return.
      </AppText>
    </Screen>
  );
}

const styles = StyleSheet.create({
  aiIcon: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
