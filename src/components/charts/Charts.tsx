import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { MerchantRow, MonthBucket } from '@/domain/stats';
import { colors, radius, spacing } from '@/theme/tokens';
import { AppText } from '../ui/AppText';

const CHART_H = 140;
const BAR_W = 22;

/**
 * Single-series monthly column chart. One hue, 4px rounded data-end, square at
 * the baseline, hairline baseline. Tap a column to read its value (mobile
 * equivalent of a hover tooltip); the latest month is labelled by default.
 */
export function MonthlyColumns({ data, format }: { data: MonthBucket[]; format: (v: number) => string }) {
  const [selected, setSelected] = useState(data.length - 1);
  const max = Math.max(...data.map((d) => d.spending), 1);
  const current = data[selected] ?? data[data.length - 1];
  return (
    <View>
      <View style={{ marginBottom: spacing.md }} accessibilityLiveRegion="polite">
        <AppText variant="caption" tone="muted">
          {current.label}
          {current.count ? ` · ${current.count} receipt${current.count === 1 ? '' : 's'}` : ''}
        </AppText>
        <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
          {format(current.spending)}
        </AppText>
      </View>
      <View style={styles.plot}>
        {data.map((d, i) => {
          const h = d.spending > 0 ? Math.max(3, Math.round((d.spending / max) * CHART_H)) : 0;
          const on = i === selected;
          return (
            <Pressable
              key={d.key}
              style={[styles.slot, on && styles.slotOn]}
              onPress={() => setSelected(i)}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${d.label}: ${format(d.spending)}, ${d.count} receipts`}
            >
              <View style={{ height: CHART_H, justifyContent: 'flex-end' }}>
                <View
                  style={[
                    styles.bar,
                    { height: h, backgroundColor: colors.chart, opacity: on ? 1 : 0.55 },
                  ]}
                />
              </View>
              <AppText variant="caption" tone={on ? 'default' : 'muted'} style={{ marginTop: spacing.xs }}>
                {d.label}
              </AppText>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** Horizontal bars for merchant share of spending; values are printed as text (table-equivalent). */
export function MerchantBars({ rows, format }: { rows: MerchantRow[]; format: (v: number) => string }) {
  const max = Math.max(...rows.map((r) => r.spending), 1);
  return (
    <View style={{ gap: spacing.md }}>
      {rows.map((r) => (
        <View key={r.merchant} accessible accessibilityLabel={`${r.merchant}: ${format(r.spending)}, ${r.count} receipts`}>
          <View style={styles.merchantHead}>
            <AppText variant="label" numberOfLines={1} style={{ flex: 1 }}>
              {r.merchant}
            </AppText>
            <AppText variant="label" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
              {format(r.spending)}
            </AppText>
          </View>
          <View style={styles.track}>
            <View style={[styles.hbar, { width: `${Math.max(2, (r.spending / max) * 100)}%` }]} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  plot: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    borderBottomWidth: StyleSheet.hairlineWidth * 2,
    borderBottomColor: colors.chartGrid,
    paddingBottom: 0,
  },
  slot: { flex: 1, alignItems: 'center', minHeight: 48, borderRadius: radius.md },
  slotOn: { backgroundColor: colors.accentSoft },
  bar: { width: BAR_W, borderTopLeftRadius: 6, borderTopRightRadius: 6 },
  merchantHead: { flexDirection: 'row', gap: spacing.sm, marginBottom: spacing.xs },
  track: { height: 10, borderRadius: radius.pill, backgroundColor: colors.surfaceSunken, overflow: 'hidden' },
  hbar: { height: 10, borderTopRightRadius: 5, borderBottomRightRadius: 5, backgroundColor: colors.chart },
});
