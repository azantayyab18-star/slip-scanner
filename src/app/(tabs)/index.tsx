import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';
import { BrandMark } from '@/components/BrandSplash';
import { ReceiptRow } from '@/components/receipt/ReceiptRow';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ChipRow, Divider } from '@/components/ui/Controls';
import { EmptyState, ErrorState, LoadingState, Notice } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Screen, SectionTitle } from '@/components/ui/Screen';
import { APP_CONFIG } from '@/config/app';
import { inRange, monthlyTrend, PERIODS, periodRange, summarize, type PeriodKey } from '@/domain/stats';
import { useApp, useMoney } from '@/state/AppState';
import { useImportPhoto } from '@/state/useImportPhoto';
import { useStartScan } from '@/state/useStartScan';
import { useReceiptList } from '@/state/useReceipts';
import { colors, radius, spacing, type as typeScale } from '@/theme/tokens';

export default function Home() {
  const { settings } = useApp();
  const money = useMoney();
  const [period, setPeriod] = useState<PeriodKey>('this_month');
  const { data, loading, error, reload } = useReceiptList({});
  const { pick, busy } = useImportPhoto();
  const { start: startScan, busy: scanning } = useStartScan();
  const cur = settings.currency;

  const view = useMemo(() => {
    if (!data) return null;
    const range = periodRange(period);
    const inPeriod = data.filter((r) => inRange(r, range));
    const same = inPeriod.filter((r) => r.currency === cur);
    return {
      summary: summarize(same),
      otherCurrency: inPeriod.length - same.length,
      months: monthlyTrend(data.filter((r) => r.currency === cur), 4).reverse(),
      recent: data.slice(0, 5),
    };
  }, [data, period, cur]);

  const actions = (
    <View style={styles.actions}>
      <Button label="Scan receipt" icon="scan" size="lg" style={{ flex: 1 }} loading={scanning} onPress={() => startScan()} />
      <Button label="Import" icon="images-outline" size="lg" variant="secondary" loading={busy} onPress={pick} accessibilityHint="Choose a receipt photo from your library" />
    </View>
  );

  return (
    <Screen refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.accent} />}>
      <View style={styles.header}>
        <View style={styles.brandRow}>
          <BrandMark size={36} />
          <AppText variant="heading">{APP_CONFIG.name}</AppText>
        </View>
      </View>

      {loading && !data ? (
        <LoadingState label="Loading your receipts…" />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : !data?.length || !view ? (
        <>
          <Card style={{ paddingVertical: spacing.sm }}>
            <EmptyState
              icon="receipt-outline"
              title="Scan your first receipt"
              message="Take a photo of a shopping receipt. We'll read the total and the VAT for you to check and save."
            />
            {actions}
          </Card>
          <Card tone="sunken">
            <View style={{ gap: spacing.md }}>
              {[
                ['sunny-outline', 'Good light and a flat receipt give the best results.'],
                ['crop-outline', 'Fit the whole receipt in the frame, including the totals.'],
                ['shield-checkmark-outline', 'Text is recognised on your phone. Nothing is uploaded.'],
              ].map(([icon, text]) => (
                <View key={text} style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'center' }}>
                  <Icon name={icon as 'sunny-outline'} size={18} color={colors.accentInk} />
                  <AppText variant="label" style={{ flex: 1 }}>
                    {text}
                  </AppText>
                </View>
              ))}
            </View>
          </Card>
        </>
      ) : (
        <>
          <ChipRow options={PERIODS} value={period} onChange={setPeriod} />

          <Card tone="accent">
            <View style={styles.summaryHead}>
              <AppText variant="overline" tone="muted">
                SPENDING · {PERIODS.find((p) => p.key === period)?.label.toUpperCase()}
              </AppText>
              <Icon name="wallet-outline" size={18} color={colors.accentInk} />
            </View>
            <AppText style={[typeScale.amount, { marginTop: spacing.xs }]} accessibilityRole="text">
              {money(view.summary.spending, cur)}
            </AppText>
            <View style={styles.statRow}>
              <View style={styles.stat}>
                <AppText variant="caption" tone="muted">
                  VAT identified
                </AppText>
                <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
                  {money(view.summary.vatIdentified, cur)}
                </AppText>
              </View>
              <View style={styles.vline} />
              <View style={styles.stat}>
                <AppText variant="caption" tone="muted">
                  Receipts
                </AppText>
                <AppText variant="heading">{view.summary.count}</AppText>
              </View>
            </View>
            {view.summary.receiptsWithoutVat > 0 ? (
              <AppText variant="caption" tone="muted" style={{ marginTop: spacing.md }}>
                VAT not identified on {view.summary.receiptsWithoutVat} of {view.summary.count} receipt
                {view.summary.count === 1 ? '' : 's'} ({money(view.summary.spendingWithoutVat, cur)}). These are excluded from the VAT figure.
              </AppText>
            ) : null}
          </Card>

          {view.otherCurrency > 0 ? (
            <Notice tone="info">
              {`${view.otherCurrency} receipt${view.otherCurrency === 1 ? '' : 's'} in other currencies ${view.otherCurrency === 1 ? 'is' : 'are'} not included in these totals.`}
            </Notice>
          ) : null}

          {actions}

          <SectionTitle title="Monthly summary" action={<Button label="Reports" variant="ghost" onPress={() => router.push('/reports')} />} />
          <Card padded={false}>
            {view.months.map((m, i) => (
              <View key={m.key}>
                {i > 0 ? <Divider /> : null}
                <View style={styles.monthRow}>
                  <AppText variant="bodyStrong" style={{ width: 48 }}>
                    {m.label}
                  </AppText>
                  <AppText variant="caption" tone="muted" style={{ flex: 1 }}>
                    {m.count} receipt{m.count === 1 ? '' : 's'}
                  </AppText>
                  <View style={{ alignItems: 'flex-end' }}>
                    <AppText variant="bodyStrong" style={{ fontVariant: ['tabular-nums'] }}>
                      {money(m.spending, cur)}
                    </AppText>
                    <AppText variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                      VAT {money(m.vat, cur)}
                    </AppText>
                  </View>
                </View>
              </View>
            ))}
          </Card>

          <SectionTitle title="Recent receipts" action={<Button label="See all" variant="ghost" onPress={() => router.push('/history')} />} />
          <Card padded={false} style={{ overflow: 'hidden' }}>
            {view.recent.map((r, i) => (
              <View key={r.id}>
                {i > 0 ? <Divider /> : null}
                <ReceiptRow receipt={r} onPress={() => router.push({ pathname: '/receipt/[id]', params: { id: r.id } })} />
              </View>
            ))}
          </Card>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: 56 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  summaryHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  actions: { flexDirection: 'row', gap: spacing.sm, padding: 0 },
  statRow: {
    flexDirection: 'row',
    marginTop: spacing.lg,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth * 2,
    borderTopColor: colors.accentBorder,
  },
  stat: { flex: 1, gap: 2 },
  vline: { width: StyleSheet.hairlineWidth * 2, backgroundColor: colors.accentBorder, marginHorizontal: spacing.lg },
  monthRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: spacing.lg, paddingVertical: spacing.md, gap: spacing.md, minHeight: 56, borderRadius: radius.md },
});
