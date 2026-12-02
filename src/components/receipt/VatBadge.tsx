import { StyleSheet, View } from 'react-native';
import type { VatStatus, VatTreatment } from '@/domain/types';
import { colors, radius, spacing } from '@/theme/tokens';
import { AppText } from '../ui/AppText';
import { Icon, type IconName } from '../ui/Icon';

export const VAT_STATUS_META: Record<VatStatus, { label: string; description: string; icon: IconName; bg: string; fg: string }> = {
  printed: {
    label: 'VAT printed',
    description: 'Taken directly from the receipt.',
    icon: 'checkmark-circle',
    bg: colors.accentSoft,
    fg: colors.accentInk,
  },
  calculated: {
    label: 'VAT calculated',
    description: 'Worked out from rates and amounts printed on the receipt.',
    icon: 'calculator',
    bg: colors.infoSoft,
    fg: colors.info,
  },
  estimated: {
    label: 'VAT estimated',
    description: 'Based on a VAT rate you chose. Not evidenced by the receipt.',
    icon: 'help-circle',
    bg: colors.warningSoft,
    fg: colors.warning,
  },
  not_identified: {
    label: 'VAT not identified',
    description: 'No reliable VAT figure. Excluded from VAT totals, not counted as zero.',
    icon: 'remove-circle-outline',
    bg: colors.surfaceSunken,
    fg: colors.inkMuted,
  },
};

export const VAT_TREATMENT_LABEL: Record<VatTreatment, string | null> = {
  standard: null,
  mixed: 'Multiple VAT rates',
  zero_rated: 'Zero-rated',
  exempt: 'VAT exempt',
  unknown: null,
};

export function VatBadge({ status, compact }: { status: VatStatus; compact?: boolean }) {
  const m = VAT_STATUS_META[status];
  return (
    <View style={[styles.badge, { backgroundColor: m.bg }]} accessibilityLabel={m.label}>
      <Icon name={m.icon} size={compact ? 12 : 14} color={m.fg} />
      <AppText variant={compact ? 'caption' : 'label'} style={{ color: m.fg, fontFamily: 'Inter_500Medium' }}>
        {compact ? m.label.replace('VAT ', '') : m.label}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    alignSelf: 'flex-start',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
});
