import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { FlatList, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { BrandMark } from '@/components/BrandSplash';
import { AppText } from '@/components/ui/AppText';
import { Button } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { APP_CONFIG } from '@/config/app';
import { useApp } from '@/state/AppState';
import { colors, radius, shadow, spacing } from '@/theme/tokens';

interface Slide {
  icon: IconName;
  title: string;
  body: string;
  points: string[];
}

const SLIDES: Slide[] = [
  {
    icon: 'scan-outline',
    title: 'Scan any receipt',
    body: 'Photograph a receipt or import one from your gallery. Text is read on your phone.',
    points: ['Works offline', 'Images stay on this device'],
  },
  {
    icon: 'pie-chart-outline',
    title: 'See the VAT you paid',
    body: `${APP_CONFIG.name} finds the VAT printed on your receipt and tells you exactly where each figure came from.`,
    points: ['Printed, calculated or estimated: always labelled', 'Unknown VAT is never counted as zero'],
  },
  {
    icon: 'create-outline',
    title: 'You stay in control',
    body: 'Review every result before saving. Correct anything the scan got wrong.',
    points: ['Warnings when totals do not add up', 'Export your records as CSV'],
  },
];

export default function Onboarding() {
  const { width } = useWindowDimensions();
  const { updateSetting } = useApp();
  const [index, setIndex] = useState(0);
  const list = useRef<FlatList<Slide>>(null);

  const finish = async () => {
    await updateSetting('onboardingComplete', true);
    router.replace('/');
  };
  const next = () => {
    if (index >= SLIDES.length - 1) return finish();
    list.current?.scrollToIndex({ index: index + 1, animated: true });
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.top}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.sm }}>
          <BrandMark size={32} />
          <AppText variant="heading">{APP_CONFIG.name}</AppText>
        </View>
        <Pressable accessibilityRole="button" onPress={finish} hitSlop={12} style={styles.skip}>
          <AppText variant="bodyStrong" tone="muted">
            Skip
          </AppText>
        </Pressable>
      </View>

      <FlatList
        ref={list}
        data={SLIDES}
        horizontal
        pagingEnabled
        bounces={false}
        showsHorizontalScrollIndicator={false}
        keyExtractor={(s) => s.title}
        onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        renderItem={({ item }) => (
          <View style={[styles.slide, { width }]}>
            <View style={styles.art}>
              <View style={styles.artInner}>
                <Icon name={item.icon} size={56} color={colors.accent} />
              </View>
            </View>
            <AppText variant="display" style={{ marginTop: spacing.xxxl }}>
              {item.title}
            </AppText>
            <AppText tone="muted" style={{ marginTop: spacing.md }}>
              {item.body}
            </AppText>
            <View style={{ marginTop: spacing.xl, gap: spacing.sm }}>
              {item.points.map((p) => (
                <View key={p} style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'center' }}>
                  <Icon name="checkmark-circle" size={18} color={colors.accent} />
                  <AppText variant="bodyStrong" style={{ flex: 1 }}>
                    {p}
                  </AppText>
                </View>
              ))}
            </View>
          </View>
        )}
      />

      <View style={styles.bottom}>
        <View style={styles.dots} accessibilityLabel={`Step ${index + 1} of ${SLIDES.length}`}>
          {SLIDES.map((s, i) => (
            <View key={s.title} style={[styles.dot, i === index && styles.dotOn]} />
          ))}
        </View>
        <Button
          label={index === SLIDES.length - 1 ? 'Get started' : 'Continue'}
          icon={index === SLIDES.length - 1 ? 'arrow-forward' : undefined}
          size="lg"
          fullWidth
          onPress={next}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: spacing.xl, height: 60 },
  skip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: spacing.sm },
  slide: { paddingHorizontal: spacing.xxl, paddingTop: spacing.xxxl },
  art: {
    height: 228,
    borderRadius: radius.xl,
    backgroundColor: colors.surface,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    ...shadow.card,
  },
  artInner: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: colors.accentSoft,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.accentBorder,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottom: { paddingHorizontal: spacing.xl, paddingBottom: spacing.xl, gap: spacing.lg },
  dots: { flexDirection: 'row', gap: spacing.xs, justifyContent: 'center', alignItems: 'center' },
  dot: { width: 8, height: 8, borderRadius: radius.pill, backgroundColor: colors.borderStrong },
  dotOn: { width: 24, backgroundColor: colors.accent },
});