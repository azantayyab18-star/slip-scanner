import * as Haptics from 'expo-haptics';
import { ActivityIndicator, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { colors, HIT, radius, shadow, spacing } from '@/theme/tokens';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';

const palette: Record<Variant, { bg: string; pressed: string; fg: string; border?: string }> = {
  primary: { bg: colors.accent, pressed: colors.accentPressed, fg: colors.inkInverse },
  secondary: { bg: colors.surface, pressed: colors.surfaceSunken, fg: colors.ink, border: colors.borderStrong },
  ghost: { bg: 'transparent', pressed: colors.surfaceSunken, fg: colors.accentInk },
  danger: { bg: colors.surface, pressed: colors.dangerSoft, fg: colors.danger, border: colors.border },
};

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: Variant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'md' | 'lg';
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
}

export function Button({
  label, onPress, variant = 'primary', icon, loading, disabled, size = 'md', fullWidth, style, accessibilityHint,
}: ButtonProps) {
  const p = palette[variant];
  const inactive = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!inactive, busy: !!loading }}
      disabled={inactive}
      onPress={() => {
        Haptics.selectionAsync().catch(() => {});
        onPress?.();
      }}
      style={({ pressed }) => [
        styles.base,
        size === 'lg' && styles.lg,
        fullWidth && styles.full,
        { backgroundColor: pressed ? p.pressed : p.bg, borderColor: p.border ?? 'transparent' },
        variant === 'primary' && !inactive && shadow.raised,
        inactive && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      <View style={styles.row}>
        {loading ? <ActivityIndicator color={p.fg} size="small" /> : icon ? <Icon name={icon} color={p.fg} size={size === 'lg' ? 22 : 18} /> : null}
        <AppText variant="bodyStrong" style={{ color: p.fg }} numberOfLines={1}>
          {label}
        </AppText>
      </View>
    </Pressable>
  );
}

export function IconButton({
  icon, label, onPress, tone = 'default', size = HIT, disabled,
}: { icon: IconName; label: string; onPress: () => void; tone?: 'default' | 'inverse' | 'danger'; size?: number; disabled?: boolean }) {
  const color = tone === 'inverse' ? colors.inkInverse : tone === 'danger' ? colors.danger : colors.ink;
  const background = tone === 'inverse' ? 'rgba(255,255,255,0.14)' : tone === 'danger' ? colors.dangerSoft : colors.surfaceSunken;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      hitSlop={8}
      onPress={onPress}
      style={({ pressed }) => [
        { width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: background },
        pressed && { opacity: 0.6 },
        disabled && { opacity: 0.4 },
      ]}
    >
      <Icon name={icon} color={color} size={22} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    minHeight: HIT,
    paddingHorizontal: spacing.xl,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  lg: { minHeight: 56, borderRadius: radius.lg, paddingHorizontal: spacing.xxl },
  full: { alignSelf: 'stretch' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  disabled: { opacity: 0.5 },
  pressed: { transform: [{ scale: 0.98 }] },
});
