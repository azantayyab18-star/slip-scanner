import { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { MerchantBars, MonthlyColumns } from '@/components/charts/Charts';
import { VAT_STATUS_META } from '@/components/receipt/VatBadge';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ChipRow } from '@/components/ui/Controls';
import { EmptyState, ErrorState, LoadingState, Notice } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Header, Screen, SectionTitle } from '@/components/ui/Screen';
import { inRange, merchantBreakdown, monthlyTrend, PERIODS, periodRange, summarize, type PeriodKey } from '@/domain/stats';
import type { VatStatus } from '@/domain/types';
import { useApp, useMoney } from '@/state/AppState';
import { useReceiptList } from '@/state/useReceipts';
import { useStartScan } from '@/state/useStartScan';
import { colors, radius, spacing, type as typeScale } from '@/theme/tokens';

export default function Reports() {
  const { start: startScan } = useStartScan();
  const { settings } = useApp();
  const money = useMoney();
  const cur = settings.currency;
  const fmt = (v: number) => money(v, cur);
  const [period, setPeriod] = useState<PeriodKey>('this_year');
  const { data, loading, error, reload } = useReceiptList({});

  const view = useMemo(() => {
    if (!data) return null;
    const same = data.filter((r) => r.currency === cur);
    const inPeriod = same.filter((r) => inRange(r, periodRange(period)));
    const byStatus: Record<VatStatus, { vat: number; count: number }> = {
      printed: { vat: 0, count: 0 }, calculated: { vat: 0, count: 0 }, estimated: { vat: 0, count: 0 }, not_identified: { vat: 0, count: 0 },
    };
    for (const r of inPeriod) {
      byStatus[r.vatStatus].count++;
      if (r.vat !== null && r.vatStatus !== 'not_identified') byStatus[r.vatStatus].vat += r.vat;
    }
    const months = monthlyTrend(same, 6);
    return {
      summary: summarize(inPeriod),
      byStatus,
      months,
      monthsWithData: months.filter((m) => m.count > 0).length,
      merchants: merchantBreakdown(inPeriod, 6),
      excludedCurrency: data.length - same.length,
    };
  }, [data, period, cur]);

  if (loading && !data) return <LoadingState />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <Screen>
      <Header title="Reports" subtitle={`Amounts in ${cur}`} back />
      {!view || !data?.length ? (
        <Card>
          <EmptyState
            icon="bar-chart-outline"
            title="No data yet"
            message="Reports are calculated from receipts you save. Scan a few receipts to see your spending and VAT."
            action={<Button label="Scan a receipt" icon="scan" onPress={() => startScan()} />}
          />
        </Card>
      ) : (
        <>
          <ChipRow options={PERIODS} value={period} onChange={setPeriod} />

          <View style={styles.tiles}>
            <Card style={styles.tile}>
              <View style={styles.tileHead}>
                <AppText variant="caption" tone="muted">
                  Spending
                </AppText>
                <Icon name="wallet-outline" size={16} color={colors.accentInk} />
              </View>
              <AppText style={[typeScale.title, { fontVariant: ['tabular-nums'] }]}>{fmt(view.summary.spending)}</AppText>
              <AppText variant="caption" tone="muted">
                {view.summary.count} receipt{view.summary.count === 1 ? '' : 's'}
              </AppText>
            </Card>
            <Card style={styles.tile}>
              <View style={styles.tileHead}>
                <AppText variant="caption" tone="muted">
                  VAT identified
                </AppText>
                <Icon name="pricetag-outline" size={16} color={colors.accentInk} />
              </View>
              <AppText style={[typeScale.title, { fontVariant: ['tabular-nums'] }]}>{fmt(view.summary.vatIdentified)}</AppText>
              <AppText variant="caption" tone="muted">
                on {view.summary.receiptsWithVat} of {view.summary.count}
              </AppText>
            </Card>
          </View>

          {view.summary.receiptsWithoutVat > 0 ? (
            <Notice tone="info" title="Some VAT is unknown">
              {`${view.summary.receiptsWithoutVat} receipt${view.summary.receiptsWithoutVat === 1 ? '' : 's'} (${fmt(view.summary.spendingWithoutVat)} of spending) ${view.summary.receiptsWithoutVat === 1 ? 'has' : 'have'} no identified VAT. ${view.summary.receiptsWithoutVat === 1 ? 'It is' : 'They are'} excluded from the VAT total, not counted as zero.`}
            </Notice>
          ) : null}
          {view.excludedCurrency > 0 ? (
            <Notice tone="info">{`${view.excludedCurrency} receipt${view.excludedCurrency === 1 ? '' : 's'} in other currencies ${view.excludedCurrency === 1 ? 'is' : 'are'} not included.`}</Notice>
          ) : null}

          <SectionTitle title="VAT by source" />
          <Card padded={false}>
            {(Object.keys(view.byStatus) as VatStatus[]).map((s, i) => {
              const m = VAT_STATUS_META[s];
              const b = view.byStatus[s];
              return (
                <View key={s} style={[styles.statusRow, i > 0 && styles.divider]}>
                  <View style={[styles.statusIcon, { backgroundColor: m.bg }]}>
                    <Icon name={m.icon} size={18} color={m.fg} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <AppText variant="bodyStrong">{m.label}</AppText>
                    <AppText variant="caption" tone="muted">
                      {b.count} receipt{b.count === 1 ? '' : 's'}
                    </AppText>
                  </View>
                  <AppText variant="bodyStrong" style={{ fontVariant: ['tabular-nums'] }}>
                    {s === 'not_identified' ? '—' : fmt(b.vat)}
                  </AppText>
                </View>
              );
            })}
          </Card>

          <SectionTitle title="Monthly spending" />
          <Card>
            {view.monthsWithData >= 2 ? (
              <MonthlyColumns data={view.months} format={fmt} />
            ) : (
              <AppText tone="muted" variant="label">
                Monthly trends appear once you have receipts from at least two different months.
              </AppText>
            )}
          </Card>

          <SectionTitle title="Top merchants" />
          <Card>
            {view.merchants.length >= 2 ? (
              <MerchantBars rows={view.merchants} format={fmt} />
            ) : (
              <AppText tone="muted" variant="label">
                A merchant breakdown appears once this period has receipts from at least two merchants.
              </AppText>
            )}
          </Card>
          <AppText variant="caption" tone="subtle">
            All figures are calculated from receipts saved on this device. Receipts without a printed date use the date they were saved.
          </AppText>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  tiles: { flexDirection: 'row', gap: spacing.md },
  tile: { flex: 1, gap: spacing.xs },
  tileHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  statusRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: spacing.lg, paddingVertical: spacing.md, minHeight: 60 },
  statusIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
});
