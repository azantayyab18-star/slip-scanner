import { Text, type TextProps, type TextStyle } from 'react-native';
import { colors, type as typeScale } from '@/theme/tokens';

export type TextVariant = keyof typeof typeScale;
export type TextTone = 'default' | 'muted' | 'subtle' | 'inverse' | 'accent' | 'danger' | 'warning';

const toneColor: Record<TextTone, string> = {
  default: colors.ink,
  muted: colors.inkMuted,
  subtle: colors.inkSubtle,
  inverse: colors.inkInverse,
  accent: colors.accentInk,
  danger: colors.danger,
  warning: colors.warning,
};

export interface AppTextProps extends TextProps {
  variant?: TextVariant;
  tone?: TextTone;
  align?: TextStyle['textAlign'];
}

export function AppText({ variant = 'body', tone = 'default', align, style, ...rest }: AppTextProps) {
  return (
    <Text
      maxFontSizeMultiplier={1.6}
      {...rest}
      style={[typeScale[variant] as TextStyle, { color: toneColor[tone], textAlign: align }, style]}
    />
  );
}
