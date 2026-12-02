import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui/AppText';
import { Card } from '@/components/ui/Card';
import { EmptyState, ErrorState, LoadingState, Notice } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Header, Screen } from '@/components/ui/Screen';
import { listSharedReceipts, type SharedReceipt } from '@/services/receiptSync';
import { useApp, useMoney } from '@/state/AppState';
import { colors, radius, spacing } from '@/theme/tokens';

export default function OrganizationReceipts() {
  const { organizationId, organizationName, organizationRole } = useApp();
  const money = useMoney();
  const [receipts, setReceipts] = useState<SharedReceipt[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!organizationId) return;
    try {
      setReceipts(await listSharedReceipts(organizationId));
      setError(null);
    } catch (loadError) {
      setError((loadError as Error).message || 'Could not load organization receipts.');
    } finally {
      setLoading(false);
    }
  }, [organizationId]);

  const refresh = () => {
    setLoading(true);
    setError(null);
    void load();
  };

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Initial async load synchronizes remote receipt data.
    void load();
  }, [load]);

  if (organizationRole !== 'admin' || !organizationId) {
    return (
      <Screen>
        <Header title="Team receipts" back />
        <Notice tone="warning">Only an organisation administrator can view team receipts.</Notice>
      </Screen>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }} edges={['top']}>
      <FlatList
        data={receipts}
        keyExtractor={(receipt) => receipt.id}
        contentContainerStyle={styles.listContent}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={refresh} tintColor={colors.accent} />}
        ListHeaderComponent={
          <View style={styles.listHeader}>
            <Header title="Team receipts" subtitle={organizationName ?? 'Organisation'} back />
            <AppText variant="caption" tone="muted">
              Receipt details synced by members. Receipt photos and raw OCR text remain on each member’s device.
            </AppText>
            {error ? <ErrorState message={error} onRetry={refresh} /> : null}
            {!loading && !error ? <AppText variant="label" tone="muted">{receipts.length} shared receipts</AppText> : null}
          </View>
        }
        renderItem={({ item }) => (
          <Card>
            <View style={styles.row}>
              <View style={styles.badge}>
                <Icon name="receipt-outline" size={18} color={colors.accentInk} />
              </View>
              <View style={styles.rowBody}>
                <View style={styles.titleRow}>
                  <AppText variant="bodyStrong" style={{ flex: 1 }} numberOfLines={2}>
                    {item.payload.merchant || 'Unknown merchant'}
                  </AppText>
                  <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
                    {money(item.payload.total, item.payload.currency)}
                  </AppText>
                </View>
                <AppText variant="caption" tone="muted">
                  {item.ownerEmail} · {item.payload.date ?? new Date(item.createdAt).toLocaleDateString()}
                </AppText>
                {item.payload.items.length ? (
                  <AppText variant="caption" tone="subtle" numberOfLines={2}>
                    {item.payload.items.map((receiptItem) => receiptItem.description).join(' · ')}
                  </AppText>
                ) : null}
              </View>
            </View>
          </Card>
        )}
        ListEmptyComponent={
          error ? <View /> : loading ? (
            <LoadingState label="Loading team receipts…" />
          ) : (
            <EmptyState
              icon="receipt-outline"
              title="No shared receipts yet"
              message="When members sync receipt details, they will appear here."
            />
          )
        }
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  listContent: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.huge, gap: spacing.md },
  listHeader: { gap: spacing.lg, paddingBottom: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md, minHeight: 56 },
  badge: {
    width: 40,
    height: 40,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBody: { flex: 1, gap: spacing.xs },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
});
