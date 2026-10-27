import { Image } from 'expo-image';
import { useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import { APP_CONFIG } from '@/config/app';
import { colors, spacing } from '@/theme/tokens';
import { AppText } from './ui/AppText';
import MARK from '../../assets/brand-mark.png';

export function BrandMark({ size = 64 }: { size?: number }) {
  return <Image source={MARK} style={{ width: size, height: size }} contentFit="contain" accessibilityIgnoresInvertColors accessible={false} />;
}

/** Short branded hand-off from the native splash: a single fade/rise, skipped with Reduce Motion. */
export function BrandSplash({ children }: { children: ReactNode }) {
  const [done, setDone] = useState(false);
  const [opacity] = useState(() => new Animated.Value(1));
  const [rise] = useState(() => new Animated.Value(0));

  useEffect(() => {
    let cancelled = false;
    AccessibilityInfo.isReduceMotionEnabled().then((reduce) => {
      if (cancelled) return;
      if (reduce) return setDone(true);
      Animated.sequence([
        Animated.timing(rise, { toValue: 1, duration: 420, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
        Animated.delay(250),
        Animated.timing(opacity, { toValue: 0, duration: 260, useNativeDriver: true }),
      ]).start(() => !cancelled && setDone(true));
    });
    return () => {
      cancelled = true;
    };
  }, [opacity, rise]);

  return (
    <View style={{ flex: 1 }}>
      {children}
      {!done ? (
        <Animated.View style={[StyleSheet.absoluteFill, styles.splash, { opacity }]} pointerEvents="none">
          <Animated.View
            style={{
              alignItems: 'center',
              gap: spacing.md,
              opacity: rise,
              transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }],
            }}
          >
            <BrandMark size={72} />
            <AppText variant="title">{APP_CONFIG.name}</AppText>
            <AppText variant="label" tone="muted">
              {APP_CONFIG.tagline}
            </AppText>
          </Animated.View>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  splash: { backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' },
});
