import { Pressable, StyleSheet, View } from 'react-native';
import type { ReceiptSummary } from '@/db/receipts';
import { useMoney } from '@/state/AppState';
import { colors, radius, spacing } from '@/theme/tokens';
import { AppText } from '../ui/AppText';
import { Icon } from '../ui/Icon';
import { VatBadge } from './VatBadge';

export function formatDisplayDate(iso: string | null, fallbackIso?: string): string {
  const s = iso ?? fallbackIso?.slice(0, 10);
  if (!s) return 'No date';
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-IE', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export function ReceiptRow({ receipt, onPress }: { receipt: ReceiptSummary; onPress: () => void }) {
  const money = useMoney();
  const name = receipt.merchant || 'Unknown merchant';
  const date = formatDisplayDate(receipt.date, receipt.createdAt);
  const vatText = receipt.vat !== null && receipt.vatStatus !== 'not_identified' ? `VAT ${money(receipt.vat, receipt.currency)}` : null;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${date}, total ${money(receipt.total, receipt.currency)}${vatText ? `, ${vatText}` : ', VAT not identified'}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSunken }]}
    >
      <View style={styles.avatar}>
        <AppText variant="bodyStrong" tone="accent">
          {name.trim().charAt(0).toUpperCase()}
        </AppText>
      </View>
      <View style={{ flex: 1, gap: 3 }}>
        <AppText variant="bodyStrong" numberOfLines={1}>
          {name}
        </AppText>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm, flexWrap: 'wrap' }}>
          <AppText variant="caption" tone="muted">
            {date}
          </AppText>
          {receipt.vatStatus !== 'printed' ? <VatBadge status={receipt.vatStatus} compact /> : null}
        </View>
      </View>
      <View style={{ alignItems: 'flex-end', gap: 3 }}>
        <AppText variant="heading" style={{ fontVariant: ['tabular-nums'] }}>
          {money(receipt.total, receipt.currency)}
        </AppText>
        {vatText ? (
          <AppText variant="caption" tone="muted" style={{ fontVariant: ['tabular-nums'] }}>
            {vatText}
          </AppText>
        ) : null}
      </View>
      <Icon name="chevron-forward" size={16} color={colors.inkSubtle} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    minHeight: 68,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: radius.md,
    backgroundColor: colors.accentSoft,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
