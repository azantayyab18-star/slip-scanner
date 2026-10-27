import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Alert, Switch, View } from 'react-native';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip, Divider, Field, ListRow } from '@/components/ui/Controls';
import { Notice } from '@/components/ui/Feedback';
import { Header, Screen, SectionTitle } from '@/components/ui/Screen';
import { APP_CONFIG, CURRENCIES, REGIONS } from '@/config/app';
import { countReceipts, deleteAllReceipts, listReceipts } from '@/db/receipts';
import { pingAi } from '@/services/ai';
import { exportReceiptsCsv } from '@/services/export';
import { deleteAllReceiptImages } from '@/services/images';
import { isOcrAvailable } from '@/services/ocr';
import { useApp } from '@/state/AppState';
import { colors, spacing } from '@/theme/tokens';

export default function Settings() {
  const { db, settings, updateSetting, notifyDataChanged, dataVersion } = useApp();
  const [count, setCount] = useState<number | null>(null);
  const [url, setUrl] = useState(settings.aiBackendUrl);
  const [token, setToken] = useState(settings.aiToken);
  const [testing, setTesting] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    countReceipts(db).then(setCount).catch(() => setCount(null));
  }, [db, dataVersion]);

  const urlValid = !url.trim() || /^https?:\/\/\S+$/i.test(url.trim());

  const saveAi = async () => {
    await updateSetting('aiBackendUrl', url.trim());
    await updateSetting('aiToken', token.trim());
  };

  const test = async () => {
    setTesting(true);
    await saveAi();
    const ok = await pingAi({ baseUrl: url, token });
    setTesting(false);
    Alert.alert(ok ? 'Connected' : 'Could not connect', ok ? 'Your AI backend is reachable.' : 'Check the URL, that the server is running, and your network.');
  };

  const doExport = async () => {
    setExporting(true);
    try {
      const rows = await listReceipts(db);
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

  const wipe = () =>
    Alert.alert('Delete all receipts?', `This permanently deletes ${count ?? 'all'} receipts and their photos from this device. It cannot be undone.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete everything',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteAllReceipts(db);
            deleteAllReceiptImages();
            notifyDataChanged();
          } catch (e) {
            Alert.alert('Could not delete', (e as Error).message);
          }
        },
      },
    ]);

  return (
    <Screen keyboard>
      <Header title="Settings" />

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

      <SectionTitle title="AI assistance (optional)" />
      <Card>
        <View style={{ gap: spacing.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <View style={{ flex: 1 }}>
              <AppText variant="bodyStrong">Use AI when scanning is unclear</AppText>
              <AppText variant="caption" tone="muted">
                Sends only the recognised text (never the photo) to your own backend. Amounts suggested by AI are kept only if they appear on the receipt.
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
          {settings.aiEnabled ? (
            <>
              <Field
                label="Backend URL"
                value={url}
                onChangeText={setUrl}
                onBlur={saveAi}
                placeholder="https://your-server.example.com"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                error={urlValid ? null : 'Enter a URL starting with https://'}
                hint="Run server/index.mjs from this project. Your Gemini key stays on the server."
              />
              <Field
                label="Access token (optional)"
                value={token}
                onChangeText={setToken}
                onBlur={saveAi}
                placeholder="Matches RECEIPTLY_CLIENT_TOKEN on the server"
                autoCapitalize="none"
                autoCorrect={false}
                secureTextEntry
              />
              <Button label="Test connection" icon="pulse-outline" variant="secondary" loading={testing} disabled={!url.trim() || !urlValid} onPress={test} />
            </>
          ) : null}
        </View>
      </Card>

      <SectionTitle title="Your data" />
      <Card padded={false}>
        <ListRow icon="albums-outline" title="Saved receipts" value={count === null ? '…' : String(count)} />
        <Divider />
        <ListRow icon="download-outline" title={exporting ? 'Preparing export…' : 'Export as CSV'} detail="Date, merchant, totals and VAT status" onPress={exporting ? undefined : doExport} />
        <Divider />
        <ListRow icon="trash-outline" title="Delete all receipts" detail="Removes every receipt and photo" destructive onPress={wipe} />
      </Card>

      <SectionTitle title="Privacy" />
      <Card>
        <View style={{ gap: spacing.sm }}>
          <AppText variant="label">• Receipts and photos are stored only on this device, in the app’s private storage.</AppText>
          <AppText variant="label">• Text recognition (Google ML Kit) runs on your phone and works offline.</AppText>
          <AppText variant="label">• Nothing is sent anywhere unless you turn on AI assistance and set your own backend.</AppText>
          <AppText variant="label">• Uninstalling the app deletes all of its data. Export a CSV first if you need a copy.</AppText>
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
      </Card>
      <AppText variant="caption" tone="subtle">
        {APP_CONFIG.name} helps you keep track of VAT shown on receipts. It is not tax advice: check figures against the original receipt before using them in a tax return.
      </AppText>
    </Screen>
  );
}
