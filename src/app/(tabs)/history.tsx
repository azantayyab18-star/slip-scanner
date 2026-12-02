import { router } from 'expo-router';
import { useDeferredValue, useMemo, useState } from 'react';
import { FlatList, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { ReceiptRow } from '@/components/receipt/ReceiptRow';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { ChipRow, Field, SearchBar } from '@/components/ui/Controls';
import { EmptyState, ErrorState, LoadingState } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Header } from '@/components/ui/Screen';
import type { ReceiptSummary } from '@/db/receipts';
import { isValidIsoDate } from '@/domain/parser/dates';
import { effectiveDate, PERIODS, periodRange, type PeriodKey } from '@/domain/stats';
import { useApp, useMoney } from '@/state/AppState';
import { useReceiptList } from '@/state/useReceipts';
import { useStartScan } from '@/state/useStartScan';
import { colors, radius, spacing } from '@/theme/tokens';

type FilterKey = PeriodKey | 'custom';
const FILTERS: { key: FilterKey; label: string }[] = [
  { key: 'all', label: 'All' },
  ...PERIODS.filter((p) => p.key !== 'all'),
  { key: 'custom', label: 'Custom' },
];

type ListEntry = { type: 'header'; key: string; label: string; total: string } | { type: 'row'; key: string; receipt: ReceiptSummary };

export default function History() {
  const { start: startScan } = useStartScan();
  const { settings } = useApp();
  const money = useMoney();
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<FilterKey>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  // Keeps typing responsive while the (local) search query catches up.
  const searchTerm = useDeferredValue(query);

  const range =
    filter === 'custom'
      ? { from: isValidIsoDate(from) ? from : null, to: isValidIsoDate(to) ? to : null }
      : periodRange(filter);
  const { data, loading, error, reload } = useReceiptList({ search: searchTerm, from: range.from, to: range.to });
  const { data: firstReceipt } = useReceiptList({ limit: 1 });

  const entries = useMemo<ListEntry[]>(() => {
    if (!data) return [];
    const out: ListEntry[] = [];
    let month = '';
    const monthTotals = new Map<string, number>();
    for (const r of data) {
      if (r.currency !== settings.currency) continue;
      const m = effectiveDate(r).slice(0, 7);
      monthTotals.set(m, (monthTotals.get(m) ?? 0) + r.total);
    }
    for (const r of data) {
      const m = effectiveDate(r).slice(0, 7);
      if (m !== month) {
        month = m;
        const [y, mo] = m.split('-').map(Number);
        out.push({
          type: 'header',
          key: `h${m}`,
          label: new Date(Date.UTC(y, mo - 1, 1)).toLocaleDateString('en-IE', { month: 'long', year: 'numeric', timeZone: 'UTC' }),
          total: money(monthTotals.get(m) ?? 0, settings.currency),
        });
      }
      out.push({ type: 'row', key: r.id, receipt: r });
    }
    return out;
  }, [data, money, settings.currency]);

  const hasAny = (firstReceipt?.length ?? 0) > 0;
  const filtered = !!searchTerm.trim() || filter !== 'all';

  return (
    <SafeAreaView style={styles.root} edges={['top']}>
      <View style={styles.top}>
        <Header title="Receipts" subtitle={data ? `${data.length} ${filtered ? 'matching' : 'saved'}` : undefined} back />
        <SearchBar value={query} onChangeText={setQuery} placeholder="Search merchant, item or note" />
        <ChipRow options={FILTERS} value={filter} onChange={setFilter} />
        {filter === 'custom' ? (
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <Field label="From" value={from} onChangeText={setFrom} placeholder="YYYY-MM-DD" maxLength={10} keyboardType="numbers-and-punctuation" error={from && !isValidIsoDate(from) ? 'Invalid date' : null} />
            <Field label="To" value={to} onChangeText={setTo} placeholder="YYYY-MM-DD" maxLength={10} keyboardType="numbers-and-punctuation" error={to && !isValidIsoDate(to) ? 'Invalid date' : null} />
          </View>
        ) : null}
      </View>

      {loading && !data ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <FlatList
          data={entries}
          keyExtractor={(e) => e.key}
          contentContainerStyle={{ paddingHorizontal: spacing.xl, paddingTop: spacing.xs, paddingBottom: spacing.huge }}
          refreshControl={<RefreshControl refreshing={false} onRefresh={reload} tintColor={colors.accent} />}
          keyboardShouldPersistTaps="handled"
          ListEmptyComponent={
            hasAny ? (
              <EmptyState
                icon="search-outline"
                title="No matching receipts"
                message="Try a different search term or date range."
                action={<Button label="Clear filters" variant="secondary" onPress={() => { setQuery(''); setFilter('all'); }} />}
              />
            ) : (
              <EmptyState
                icon="receipt-outline"
                title="No receipts yet"
                message="Receipts you scan and save will appear here, even after restarting the app."
                action={<Button label="Scan a receipt" icon="scan" onPress={() => startScan()} />}
              />
            )
          }
          renderItem={({ item, index }) =>
            item.type === 'header' ? (
              <View style={[styles.monthHeader, index > 0 && { marginTop: spacing.lg }]}>
                <View style={styles.monthLabel}>
                  <Icon name="calendar-outline" size={14} color={colors.inkSubtle} />
                  <AppText variant="label" tone="muted">
                    {item.label}
                  </AppText>
                </View>
                <AppText variant="bodyStrong" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
                  {item.total}
                </AppText>
              </View>
            ) : (
              <View style={[styles.rowWrap, isFirstInGroup(entries, index) && styles.first, isLastInGroup(entries, index) && styles.last]}>
                {!isFirstInGroup(entries, index) ? <View style={styles.sep} /> : null}
                <ReceiptRow receipt={item.receipt} onPress={() => router.push({ pathname: '/receipt/[id]', params: { id: item.receipt.id } })} />
              </View>
            )
          }
        />
      )}
    </SafeAreaView>
  );
}

const isFirstInGroup = (e: ListEntry[], i: number) => e[i - 1]?.type !== 'row';
const isLastInGroup = (e: ListEntry[], i: number) => e[i + 1]?.type !== 'row';

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { paddingHorizontal: spacing.xl, paddingTop: spacing.sm, paddingBottom: spacing.md, gap: spacing.md },
  monthHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: spacing.sm, paddingHorizontal: spacing.xs },
  monthLabel: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  rowWrap: {
    backgroundColor: colors.surface,
    borderLeftWidth: StyleSheet.hairlineWidth * 2,
    borderRightWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.border,
    overflow: 'hidden',
  },
  first: { borderTopWidth: StyleSheet.hairlineWidth * 2, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg },
  last: { borderBottomWidth: StyleSheet.hairlineWidth * 2, borderBottomLeftRadius: radius.lg, borderBottomRightRadius: radius.lg },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: spacing.lg },
});
