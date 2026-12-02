import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Alert, Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { formatDisplayDate } from '@/components/receipt/ReceiptRow';
import { VAT_STATUS_META, VAT_TREATMENT_LABEL, VatBadge } from '@/components/receipt/VatBadge';
import { AppText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Divider } from '@/components/ui/Controls';
import { ErrorState, LoadingState } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Header, Screen, SectionTitle } from '@/components/ui/Screen';
import { deleteReceipt } from '@/db/receipts';
import { formatRate } from '@/domain/money';
import { validateReceipt } from '@/domain/validate';
import { deleteReceiptImage, imageExists } from '@/services/images';
import { useApp, useMoney } from '@/state/AppState';
import { useReceipt } from '@/state/useReceipts';
import { colors, radius, spacing, type as typeScale } from '@/theme/tokens';

const SOURCE_LABEL = { ocr: 'Scanned on device', ocr_ai: 'Scanned, with AI assistance', manual: 'Entered manually' } as const;

export default function ReceiptDetails() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { db, settings, notifyDataChanged } = useApp();
  const money = useMoney();
  const { data: r, loading, error, reload } = useReceipt(id);
  const [viewer, setViewer] = useState(false);
  const [deleting, setDeleting] = useState(false);

  if (loading && !r) return <LoadingState />;
  if (error || !r) {
    return (
      <Screen>
        <Header title="Receipt" back />
        <ErrorState message={error ?? 'Receipt not found.'} onRetry={reload} />
      </Screen>
    );
  }

  const fmt = (v: number) => money(v, r.currency);
  const hasImage = imageExists(r.imageUri);
  const warnings = validateReceipt(r, { region: settings.region }).filter((i) => i.severity === 'warning');
  const treatment = VAT_TREATMENT_LABEL[r.vatTreatment];

  const confirmDelete = () =>
    Alert.alert('Delete this receipt?', 'The receipt and its photo will be permanently removed from this device.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDeleting(true);
          try {
            const res = await deleteReceipt(db, r.id);
            deleteReceiptImage(res?.imageUri);
            notifyDataChanged();
            router.back();
          } catch (e) {
            setDeleting(false);
            Alert.alert('Could not delete', (e as Error).message);
          }
        },
      },
    ]);

  return (
    <Screen>
      <Header
        title={r.merchant || 'Unknown merchant'}
        subtitle={formatDisplayDate(r.date, r.createdAt) + (r.date ? '' : ' (date saved)')}
        back
        right={<IconButton icon="create-outline" label="Edit receipt" onPress={() => router.push({ pathname: '/review', params: { receiptId: r.id } })} />}
      />

      <Card>
        <View style={styles.totalHead}>
          <AppText variant="overline" tone="muted">
            TOTAL PAID
          </AppText>
          <Icon name="wallet-outline" size={18} color={colors.accentInk} />
        </View>
        <AppText style={[typeScale.amount, { marginTop: spacing.xs }]}>{fmt(r.total)}</AppText>
        {r.discount ? (
          <AppText variant="label" tone="accent" style={{ marginTop: 2 }}>
            You saved {fmt(r.discount)}
          </AppText>
        ) : null}
        <View style={styles.vatRow}>
          <View style={{ gap: 4, flex: 1 }}>
            <AppText variant="caption" tone="muted">
              VAT
            </AppText>
            <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
              {r.vat !== null && r.vatStatus !== 'not_identified' ? fmt(r.vat) : 'Not identified'}
            </AppText>
          </View>
          <VatBadge status={r.vatStatus} />
        </View>
        <AppText variant="caption" tone="muted" style={{ marginTop: spacing.sm }}>
          {VAT_STATUS_META[r.vatStatus].description}
          {treatment ? ` · ${treatment}` : ''}
        </AppText>
      </Card>

      {warnings.length ? (
        <Card tone="sunken">
          {warnings.map((w) => (
            <AppText key={w.code} variant="label" tone="warning">
              {w.message}
            </AppText>
          ))}
        </Card>
      ) : null}

      {hasImage ? (
        <Pressable accessibilityRole="imagebutton" accessibilityLabel="View receipt photo full screen" onPress={() => setViewer(true)}>
          <Card padded={false} style={{ overflow: 'hidden' }}>
            <Image source={{ uri: r.imageUri! }} style={{ height: 200 }} contentFit="cover" />
            <View style={styles.imageHint}>
              <AppText variant="caption" tone="inverse">
                Tap to view
              </AppText>
            </View>
          </Card>
        </Pressable>
      ) : null}

      <SectionTitle title="Breakdown" />
      <Card padded={false}>
        {r.subtotal !== null ? <Line label="Subtotal" value={fmt(r.subtotal)} /> : null}
        {r.discount ? (
          <>
            {r.subtotal !== null ? <Divider /> : null}
            <Line label="Discount" value={`−${fmt(r.discount)}`} />
          </>
        ) : null}
        {r.vatLines.map((l, i) => (
          <View key={i}>
            <Divider />
            <Line
              label={`VAT ${l.code ? `${l.code} ` : ''}${l.rateBp !== null ? formatRate(l.rateBp) : ''}`}
              detail={[l.net !== null ? `net ${fmt(l.net)}` : null, l.gross !== null ? `gross ${fmt(l.gross)}` : null, l.source !== 'printed' ? l.source : null].filter(Boolean).join(' · ')}
              value={l.vat !== null ? fmt(l.vat) : '–'}
            />
          </View>
        ))}
        <Divider />
        <Line label="Total" value={fmt(r.total)} strong />
      </Card>

      {r.items.length ? (
        <>
          <SectionTitle title={`Items (${r.items.length})`} />
          <Card padded={false}>
            {r.items.map((it, i) => (
              <View key={i}>
                {i > 0 ? <Divider /> : null}
                <Line
                  label={it.description}
                  detail={[it.quantity !== null && it.unitPrice !== null ? `${it.quantity} × ${fmt(it.unitPrice)}` : null, it.vatCode ? `VAT code ${it.vatCode}` : null].filter(Boolean).join(' · ')}
                  value={fmt(it.amount)}
                />
              </View>
            ))}
          </Card>
        </>
      ) : null}

      {r.note ? (
        <>
          <SectionTitle title="Note" />
          <Card>
            <AppText>{r.note}</AppText>
          </Card>
        </>
      ) : null}

      <AppText variant="caption" tone="subtle">
        {SOURCE_LABEL[r.source]} · Saved {new Date(r.createdAt).toLocaleString('en-IE')}
        {r.updatedAt !== r.createdAt ? ` · Edited ${new Date(r.updatedAt).toLocaleString('en-IE')}` : ''}
      </AppText>

      <Button label="Delete receipt" icon="trash-outline" variant="danger" size="lg" loading={deleting} onPress={confirmDelete} />

      <Modal visible={viewer} animationType="fade" onRequestClose={() => setViewer(false)} statusBarTranslucent>
        <SafeAreaView style={{ flex: 1, backgroundColor: colors.camera }}>
          <View style={{ padding: spacing.lg }}>
            <IconButton icon="close" label="Close photo" tone="inverse" onPress={() => setViewer(false)} />
          </View>
          {r.imageUri ? <Image source={{ uri: r.imageUri }} style={{ flex: 1 }} contentFit="contain" accessibilityLabel="Receipt photo" /> : null}
        </SafeAreaView>
      </Modal>
    </Screen>
  );
}

function Line({ label, value, detail, strong }: { label: string; value: string; detail?: string; strong?: boolean }) {
  return (
    <View style={styles.line}>
      <View style={{ flex: 1 }}>
        <AppText variant={strong ? 'bodyStrong' : 'body'}>{label}</AppText>
        {detail ? (
          <AppText variant="caption" tone="muted">
            {detail}
          </AppText>
        ) : null}
      </View>
      <AppText variant={strong ? 'heading' : 'bodyStrong'} style={{ fontVariant: ['tabular-nums'] }}>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  totalHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  vatRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: colors.border,
  },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 56 },
  imageHint: {
    position: 'absolute',
    right: spacing.md,
    bottom: spacing.md,
    backgroundColor: colors.scrim,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
  },
});
