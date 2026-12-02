import { Pressable, StyleSheet, View, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { colors, radius, shadow, spacing } from '@/theme/tokens';

export interface CardProps extends ViewProps {
  padded?: boolean;
  tone?: 'surface' | 'sunken' | 'accent';
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  accessibilityLabel?: string;
}

export function Card({ padded = true, tone = 'surface', style, onPress, children, accessibilityLabel, ...rest }: CardProps) {
  const content = [
    styles.card,
    tone === 'sunken' && styles.sunken,
    tone === 'accent' && styles.accent,
    padded && styles.padded,
    style,
  ];
  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => [...content, pressed && { backgroundColor: colors.surfaceSunken }]}
      >
        {children}
      </Pressable>
    );
  }
  return (
    <View style={content} {...rest}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.border,
    ...shadow.card,
  },
  sunken: { backgroundColor: colors.surfaceSunken, shadowOpacity: 0, elevation: 0 },
  accent: { backgroundColor: colors.accentSoft, borderColor: colors.accentBorder, shadowOpacity: 0, elevation: 0 },
  padded: { padding: spacing.xl },
});
