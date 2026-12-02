import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { colors, fonts, radius, spacing } from '@/theme/tokens';
import { AppText } from './AppText';
import { Button } from './Button';
import { Icon, type IconName } from './Icon';

export function EmptyState({
  icon, title, message, action,
}: { icon: IconName; title: string; message: string; action?: ReactNode }) {
  return (
    <View style={styles.empty} accessible accessibilityLabel={`${title}. ${message}`}>
      <View style={styles.emptyIcon}>
        <Icon name={icon} size={28} color={colors.accent} />
      </View>
      <AppText variant="heading" align="center">
        {title}
      </AppText>
      <AppText tone="muted" align="center" style={{ maxWidth: 320 }}>
        {message}
      </AppText>
      {action ? <View style={{ marginTop: spacing.md, alignSelf: 'stretch' }}>{action}</View> : null}
    </View>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return (
    <View style={styles.center} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.accent} size="large" />
      <AppText tone="muted" variant="label">
        {label}
      </AppText>
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View style={styles.center}>
      <View style={[styles.emptyIcon, { backgroundColor: colors.dangerSoft }]}>
        <Icon name="alert-circle-outline" size={28} color={colors.danger} />
      </View>
      <AppText variant="heading" align="center">
        Something went wrong
      </AppText>
      <AppText tone="muted" align="center" style={{ maxWidth: 320 }}>
        {message}
      </AppText>
      {onRetry ? <Button label="Try again" variant="secondary" icon="refresh" onPress={onRetry} /> : null}
    </View>
  );
}

type NoticeTone = 'info' | 'warning' | 'danger' | 'success';
const noticeStyle: Record<NoticeTone, { bg: string; fg: string; border: string; icon: IconName }> = {
  info: { bg: colors.infoSoft, fg: colors.info, border: '#D3E0F6', icon: 'information-circle-outline' },
  warning: { bg: colors.warningSoft, fg: colors.warning, border: '#F3E1BC', icon: 'warning-outline' },
  danger: { bg: colors.dangerSoft, fg: colors.danger, border: '#F5D3CF', icon: 'alert-circle-outline' },
  success: { bg: colors.accentSoft, fg: colors.accentInk, border: colors.accentBorder, icon: 'checkmark-circle-outline' },
};

export function Notice({ tone = 'info', title, children }: { tone?: NoticeTone; title?: string; children: ReactNode }) {
  const s = noticeStyle[tone];
  return (
    <View style={[styles.notice, { backgroundColor: s.bg, borderColor: s.border }]} accessibilityRole="summary">
      <Icon name={s.icon} size={18} color={s.fg} />
      <View style={{ flex: 1, gap: 2 }}>
        {title ? (
          <AppText variant="label" style={{ color: s.fg }}>
            {title}
          </AppText>
        ) : null}
        {typeof children === 'string' ? (
          <AppText variant="label" style={{ color: colors.ink, fontFamily: fonts.regular }}>
            {children}
          </AppText>
        ) : (
          children
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.huge, paddingHorizontal: spacing.xl },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xs,
  },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: spacing.md, padding: spacing.xxl },
  notice: {
    flexDirection: 'row',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
    alignItems: 'flex-start',
  },
});
