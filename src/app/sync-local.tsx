import { router } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { AppText } from '@/components/ui/AppText';
import { Notice } from '@/components/ui/Feedback';
import { Header, Screen } from '@/components/ui/Screen';
import { assignLocalReceipts, countUnassignedReceipts } from '@/db/receipts';
import { useApp } from '@/state/AppState';
import { spacing } from '@/theme/tokens';

export default function SyncLocal() {
  const {
    db,
    session,
    organizationId,
    organizationName,
    updateSetting,
    notifyDataChanged,
  } = useApp();
  const [count, setCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadCount = useCallback(async () => {
    try {
      const result = await countUnassignedReceipts(db);
      setError(null);
      setCount(result);
      if (result === 0) {
        await updateSetting('receiptSyncConsent', 'accepted');
        router.replace('/');
      }
    } catch (loadError) {
      setError((loadError as Error).message || 'Could not check local receipts.');
    }
  }, [db, updateSetting]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Initial async load reads the local database.
    void loadCount();
  }, [loadCount]);

  const choose = async (upload: boolean) => {
    if (!session) {
      setError('Sign in before choosing receipt sync.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await assignLocalReceipts(
        db,
        session.user.id,
        upload ? organizationId : null,
        upload ? 'pending' : 'local_only',
      );
      await updateSetting('receiptSyncConsent', upload ? 'accepted' : 'declined');
      notifyDataChanged();
      router.replace('/');
    } catch (choiceError) {
      setError((choiceError as Error).message || 'Could not save your receipt choice.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Header title="Your existing receipts" />
      {count === null && !error ? <Notice>Checking this device for receipts…</Notice> : null}
      {error ? (
        <>
          <Notice tone="danger" title="Could not continue">{error}</Notice>
          <Button label="Try again" variant="secondary" onPress={() => void loadCount()} />
        </>
      ) : null}
      {count !== null && count > 0 ? (
        <>
          <AppText variant="body">
            There are {count} receipts saved on this device. Choose whether to upload their structured details to your account.
          </AppText>
          <Card>
            <View style={{ gap: spacing.sm }}>
              <AppText variant="bodyStrong">What is included?</AppText>
              <AppText variant="label" tone="muted">
                Merchant, date, totals, VAT details, line items and your note.
              </AppText>
              <AppText variant="label" tone="muted">
                Receipt photos and raw OCR text stay on this device and are never uploaded.
              </AppText>
              {organizationId ? (
                <AppText variant="label" tone="muted">
                  If you sync, the receipt details will be visible to administrators of {organizationName ?? 'your organisation'}.
                </AppText>
              ) : null}
            </View>
          </Card>
          <Button
            label="Sync existing receipt details"
            fullWidth
            loading={busy}
            onPress={() => void choose(true)}
          />
          <Button
            label="Keep existing receipts on this device"
            variant="secondary"
            fullWidth
            disabled={busy}
            onPress={() => void choose(false)}
          />
        </>
      ) : null}
    </Screen>
  );
}
