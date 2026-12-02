import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { colors, fonts, HIT, radius, spacing } from '@/theme/tokens';
import { AppText } from './AppText';
import { Icon, type IconName } from './Icon';

export function Chip({
  label, selected, onPress, icon,
}: { label: string; selected?: boolean; onPress: () => void; icon?: IconName }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && { opacity: 0.75 }]}
    >
      {icon ? <Icon name={icon} size={14} color={selected ? colors.inkInverse : colors.inkMuted} /> : null}
      <AppText variant="label" style={{ color: selected ? colors.inkInverse : colors.ink }}>
        {label}
      </AppText>
    </Pressable>
  );
}

export function ChipRow<T extends string>({
  options, value, onChange,
}: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: spacing.sm, paddingRight: spacing.xl }}>
      {options.map((o) => (
        <Chip key={o.key} label={o.label} selected={o.key === value} onPress={() => onChange(o.key)} />
      ))}
    </ScrollView>
  );
}

export interface FieldProps extends TextInputProps {
  label: string;
  error?: string | null;
  hint?: string;
  prefix?: string;
}

export function Field({ label, error, hint, prefix, style, ...rest }: FieldProps) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={{ gap: spacing.xs, flex: 1 }}>
      <AppText variant="label" tone="muted">
        {label}
      </AppText>
      <View style={[styles.input, focused && styles.inputFocused, !!error && styles.inputError]}>
        {prefix ? (
          <AppText tone="muted" style={{ marginRight: spacing.xs }}>
            {prefix}
          </AppText>
        ) : null}
        <TextInput
          accessibilityLabel={label}
          placeholderTextColor={colors.inkSubtle}
          selectionColor={colors.accent}
          {...rest}
          onFocus={(e) => {
            setFocused(true);
            rest.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            rest.onBlur?.(e);
          }}
          style={[styles.textInput, style]}
        />
      </View>
      {error ? (
        <AppText variant="caption" tone="danger">
          {error}
        </AppText>
      ) : hint ? (
        <AppText variant="caption" tone="subtle">
          {hint}
        </AppText>
      ) : null}
    </View>
  );
}

export function SearchBar({ value, onChangeText, placeholder }: { value: string; onChangeText: (s: string) => void; placeholder: string }) {
  return (
    <View style={[styles.input, styles.search]}>
      <Icon name="search" size={18} color={colors.inkSubtle} />
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.inkSubtle}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        autoCorrect={false}
        style={[styles.textInput, { marginLeft: spacing.sm }]}
      />
      {value ? (
        <Pressable accessibilityLabel="Clear search" onPress={() => onChangeText('')} hitSlop={12}>
          <Icon name="close-circle" size={18} color={colors.inkSubtle} />
        </Pressable>
      ) : null}
    </View>
  );
}

export function ListRow({
  icon, title, detail, value, onPress, destructive,
}: { icon?: IconName; title: string; detail?: string; value?: string; onPress?: () => void; destructive?: boolean }) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={[title, value, detail].filter(Boolean).join(', ')}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surfaceSunken }]}
    >
      {icon ? (
        <View style={[styles.rowIcon, destructive && { backgroundColor: colors.dangerSoft }]}>
          <Icon name={icon} size={18} color={destructive ? colors.danger : colors.accentInk} />
        </View>
      ) : null}
      <View style={{ flex: 1 }}>
        <AppText variant="bodyStrong" tone={destructive ? 'danger' : 'default'}>
          {title}
        </AppText>
        {detail ? (
          <AppText variant="caption" tone="muted">
            {detail}
          </AppText>
        ) : null}
      </View>
      {value ? (
        <AppText variant="label" tone="muted">
          {value}
        </AppText>
      ) : null}
      {onPress ? <Icon name="chevron-forward" size={16} color={colors.inkSubtle} /> : null}
    </Pressable>
  );
}

export function Divider() {
  return <View style={{ height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginLeft: spacing.lg }} />;
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 44,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  input: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: HIT,
    paddingHorizontal: spacing.lg,
    borderRadius: radius.md,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.borderStrong,
    backgroundColor: colors.surface,
  },
  inputFocused: { borderColor: colors.accent, borderWidth: 1.5 },
  inputError: { borderColor: colors.danger },
  search: { borderRadius: radius.pill, borderColor: 'transparent', backgroundColor: colors.surfaceSunken },
  textInput: { flex: 1, fontFamily: fonts.regular, fontSize: 16, color: colors.ink, paddingVertical: spacing.sm },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 60,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  rowIcon: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    backgroundColor: colors.accentSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
