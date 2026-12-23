import { ReceiptPhotos } from '@/components/receipt/ReceiptPhotos';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon, type IconName } from '@/components/ui/Icon';
import { AI_AVAILABLE, AI_BACKEND } from '@/config/app';
import { applyVoucher } from '@/domain/parser/voucher';
import { mergeAiResult } from '@/domain/aiMerge';
import { isWeakExtraction, parseReceiptText } from '@/domain/parser/parseReceipt';
import type { ReceiptDraft } from '@/domain/types';
import { requestAiParse } from '@/services/ai';
import { OcrUnavailableError, recognizeReceipt } from '@/services/ocr';
import { useApp } from '@/state/AppState';
import { putDraft } from '@/state/drafts';
import { useStartScan } from '@/state/useStartScan';
import { colors, radius, spacing } from '@/theme/tokens';

type Step = 'ocr' | 'parse' | 'ai';
type Failure = { kind: 'unavailable' | 'no_text' | 'error'; message: string };

const STEPS: { key: Step; label: string }[] = [
  { key: 'ocr', label: 'Reading text on the receipt' },
  { key: 'parse', label: 'Finding totals and VAT' },
  { key: 'ai', label: 'Checking with AI assistance' },
];

export default function Process() {
  const { uri, voucherUri: voucher } = useLocalSearchParams<{ uri: string; voucherUri?: string }>();
  const voucherUri = typeof voucher === 'string' && /^(file|content):/.test(voucher) ? voucher : undefined;
  const { settings } = useApp();
  const { start: startScan } = useStartScan();
  const [step, setStep] = useState<Step>('ocr');
  const [failure, setFailure] = useState<Failure | null>(null);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const started = useRef(false);
  const aiActive = settings.aiEnabled && AI_AVAILABLE;

  const goReview = useCallback(
    (draft: ReceiptDraft) => {
      const id = putDraft({ draft, imageUri: uri ?? null, voucherImageUri: voucherUri });
      router.replace({ pathname: '/review', params: { draftId: id } });
    },
    [uri, voucherUri],
  );

  const run = useCallback(async () => {
    if (!uri) {
      setFailure({ kind: 'error', message: 'No image was provided.' });
      return;
    }
    setFailure(null);
    setStep('ocr');
    try {
      const ocr = await recognizeReceipt(uri);
      if (!ocr.rows.join('').trim()) {
        setFailure({ kind: 'no_text', message: 'No text could be read from this photo. Try again with better light and the receipt flat.' });
        return;
      }
      const voucherRows = voucherUri
        ? await recognizeReceipt(voucherUri).then(result => result.rows, () => [])
        : null;
      setStep('parse');
      let draft = parseReceiptText(ocr.rows, { defaultCurrency: settings.currency, region: settings.region });
      if (voucherRows) draft = applyVoucher(draft, voucherRows);
      if (aiActive && isWeakExtraction(draft)) {
        setStep('ai');
        try {
          const ai = await requestAiParse(AI_BACKEND, draft.rawText, { currency: settings.currency, region: settings.region });
          draft = mergeAiResult(draft, ai, { region: settings.region }).draft;
        } catch (e) {
          draft = { ...draft, notes: [...draft.notes, `AI assistance unavailable: ${(e as Error).message}`] };
          setAiNote((e as Error).message);
        }
      }
      goReview(draft);
    } catch (e) {
      if (e instanceof OcrUnavailableError) setFailure({ kind: 'unavailable', message: e.message });
      else setFailure({ kind: 'error', message: (e as Error)?.message || 'Text recognition failed.' });
    }
  }, [uri, voucherUri, settings, aiActive, goReview]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    run();
  }, [run]);

  const visibleSteps = STEPS.filter((s) => s.key !== 'ai' || aiActive);
  const stepIndex = visibleSteps.findIndex((s) => s.key === step);

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.topBar}>
        <IconButton icon="chevron-back" label="Go back" onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      </View>
      <View style={styles.imageWrap}>
        {uri ? <ReceiptPhotos uri={uri} voucherUri={voucherUri} /> : null}
        <View style={styles.imageShade} />
      </View>

      <View style={styles.panel}>
        {failure ? (
          <Card>
            <View style={{ gap: spacing.md }}>
              <View style={styles.failIcon}>
                <Icon
                  name={failure.kind === 'unavailable' ? 'construct-outline' : failure.kind === 'no_text' ? 'eye-off-outline' : 'alert-circle-outline'}
                  size={24}
                  color={failure.kind === 'error' ? colors.danger : colors.warning}
                />
              </View>
              <AppText variant="heading">
                {failure.kind === 'unavailable'
                  ? 'Text recognition needs a development build'
                  : failure.kind === 'no_text'
                    ? 'No text found'
                    : 'Could not read this receipt'}
              </AppText>
              <AppText tone="muted">{failure.message}</AppText>
              <View style={{ gap: spacing.sm, marginTop: spacing.xs }}>
                {failure.kind !== 'unavailable' ? <Button label="Try again" icon="refresh" size="lg" onPress={run} fullWidth /> : null}
                <Button label="Take another photo" icon="camera" variant="secondary" size="lg" onPress={() => startScan({ replace: true })} fullWidth />
              </View>
            </View>
          </Card>
        ) : (
          <Card>
            <View style={{ gap: spacing.lg }} accessibilityLiveRegion="polite">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <ActivityIndicator color={colors.accent} />
                <AppText variant="heading">Processing receipt</AppText>
              </View>
              {visibleSteps.map((s, i) => {
                const state = i < stepIndex ? 'done' : i === stepIndex ? 'active' : 'todo';
                const icon: IconName = state === 'done' ? 'checkmark-circle' : state === 'active' ? 'ellipse' : 'ellipse-outline';
                return (
                  <View key={s.key} style={[styles.step, state === 'active' && styles.stepActive]}>
                    <Icon name={icon} size={18} color={state === 'todo' ? colors.borderStrong : colors.accent} />
                    <AppText variant={state === 'active' ? 'bodyStrong' : 'body'} tone={state === 'todo' ? 'subtle' : 'default'}>
                      {s.label}
                    </AppText>
                  </View>
                );
              })}
              {aiNote ? (
                <AppText variant="caption" tone="muted">
                  {aiNote}
                </AppText>
              ) : null}
              <AppText variant="caption" tone="muted">
                Text recognition runs on your device.{aiActive ? ' If needed, the recognised text (not the photo) is sent to Slipora AI.' : ''}
              </AppText>
            </View>
          </Card>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
  topBar: { paddingHorizontal: spacing.sm },
  imageWrap: { flex: 1, marginHorizontal: spacing.lg, marginBottom: spacing.lg, borderRadius: radius.xl, overflow: 'hidden', backgroundColor: colors.surfaceSunken },
  imageShade: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(15,27,45,0.18)' },
  panel: { paddingHorizontal: spacing.lg, paddingBottom: spacing.lg },
  step: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: 40,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
  },
  stepActive: { backgroundColor: colors.accentSoft },
  failIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: colors.warningSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
