import { ReceiptPhotos } from '@/components/receipt/ReceiptPhotos';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { VAT_STATUS_META, VAT_TREATMENT_LABEL } from '@/components/receipt/VatBadge';
import { AppText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Chip, Field } from '@/components/ui/Controls';
import { ErrorState, LoadingState, Notice } from '@/components/ui/Feedback';
import { Icon } from '@/components/ui/Icon';
import { Header, Screen, SectionTitle } from '@/components/ui/Screen';
import { CURRENCIES, CURRENT_VAT_RATES_BP } from '@/config/app';
import { getReceipt, insertReceipt, newId, updateReceipt, type ReceiptInput } from '@/db/receipts';
import { deriveDraftValues, sourceLabel } from '@/domain/derive';
import { formatRate, parseUserAmount, toInputString, vatFromGross } from '@/domain/money';
import { isValidIsoDate, todayIso } from '@/domain/parser/dates';
import type { FieldConfidence, FieldSources, ReceiptDraft, ValueSource, VatLine, VatStatus, VatTreatment } from '@/domain/types';
import { hasBlockingIssues, validateReceipt } from '@/domain/validate';
import { deleteReceiptImage, persistReceiptImage } from '@/services/images';
import { useApp, useMoney } from '@/state/AppState';
import { dropDraft, getDraft } from '@/state/drafts';
import { useStartScan } from '@/state/useStartScan';
import { colors, radius, spacing } from '@/theme/tokens';

interface Form {
  merchant: string;
  date: string;
  currency: string;
  subtotal: string;
  discount: string;
  voucher: string;
  vat: string;
  total: string;
  vatStatus: VatStatus;
  vatTreatment: VatTreatment;
  vatLines: VatLine[];
  note: string;
  sources: FieldSources;
  dateCandidates?: string[];
}

/** Provenance for receipts saved before field sources existed: non-null means printed. */
function initialSources(d: Pick<ReceiptDraft, 'merchant' | 'date' | 'currency' | 'currencyDetected' | 'subtotal' | 'discount' | 'vat' | 'total' | 'vatStatus'>): FieldSources {
  const value = (v: number | string | null): ValueSource => (v === null || v === '' ? 'unidentified' : 'printed');
  return {
    merchant: value(d.merchant),
    date: value(d.date),
    currency: d.currencyDetected ? 'printed' : 'unidentified',
    subtotal: value(d.subtotal),
    discount: value(d.discount),
    vat: d.vatStatus === 'not_identified' ? 'unidentified' : d.vatStatus,
    total: value(d.total),
  };
}

function toForm(d: Pick<ReceiptDraft, 'merchant' | 'date' | 'currency' | 'subtotal' | 'discount' | 'voucher' | 'vat' | 'total' | 'vatStatus' | 'vatTreatment' | 'vatLines' | 'dateCandidates'>, note: string | null, sources: FieldSources): Form {
  return {
    merchant: d.merchant ?? '',
    date: d.date ?? '',
    currency: d.currency,
    subtotal: toInputString(d.subtotal),
    discount: toInputString(d.discount),
    voucher: toInputString(d.voucher ?? null),
    vat: toInputString(d.vat),
    total: toInputString(d.total),
    vatStatus: d.vatStatus,
    vatTreatment: d.vatTreatment,
    vatLines: d.vatLines,
    note: note ?? '',
    sources,
    dateCandidates: d.dateCandidates,
  };
}

const SOURCE_KEY: Partial<Record<keyof Form, keyof FieldSources>> = {
  merchant: 'merchant',
  date: 'date',
  currency: 'currency',
  subtotal: 'subtotal',
  discount: 'discount',
  vat: 'vat',
  total: 'total',
};

const CONFIDENCE_LABEL: Record<FieldConfidence, string | undefined> = {
  high: undefined,
  medium: 'Please check',
  low: 'Low confidence. Please check',
  none: undefined,
};

/**
 * One editable VAT line. Values are local while typing and committed on blur, so
 * partial input does not repeatedly re-run the derivation rules.
 */
function VatLineEditor({
  line,
  index,
  onChange,
  onRemove,
}: {
  line: VatLine;
  index: number;
  onChange: (line: VatLine) => void;
  onRemove: () => void;
}) {
  const [rate, setRate] = useState(line.rateBp === null ? '' : String(line.rateBp / 100));
  const [net, setNet] = useState(toInputString(line.net));
  const [vat, setVat] = useState(toInputString(line.vat));
  const [gross, setGross] = useState(toInputString(line.gross));

  const commit = () => {
    const rateValue = rate.trim() === '' ? null : Math.round(Number(rate.replace(',', '.')) * 100);
    onChange({
      ...line,
      rateBp: rateValue !== null && Number.isFinite(rateValue) && rateValue >= 0 && rateValue <= 3000 ? rateValue : null,
      net: net.trim() === '' ? null : parseUserAmount(net),
      vat: vat.trim() === '' ? null : parseUserAmount(vat),
      gross: gross.trim() === '' ? null : parseUserAmount(gross),
    });
  };

  return (
    <View style={styles.vatEdit}>
      <View style={{ flexDirection: 'row', gap: spacing.sm, alignItems: 'flex-start' }}>
        <View style={{ flex: 1 }}>
          <Field
            label={`Line ${index + 1} rate %`}
            value={rate}
            onChangeText={setRate}
            onBlur={commit}
            placeholder="?"
            keyboardType="decimal-pad"
            hint={sourceLabel(line.rateSource)}
          />
        </View>
        <View style={{ paddingTop: 22 }}>
          <IconButton icon="close" label={`Remove VAT line ${index + 1}`} size={36} onPress={onRemove} />
        </View>
      </View>
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <Field label="Line net" value={net} onChangeText={setNet} onBlur={commit} placeholder="–" keyboardType="decimal-pad" />
        <Field label="Line VAT" value={vat} onChangeText={setVat} onBlur={commit} placeholder="–" keyboardType="decimal-pad" hint={sourceLabel(line.source)} />
        <Field label="Line gross" value={gross} onChangeText={setGross} onBlur={commit} placeholder="–" keyboardType="decimal-pad" />
      </View>
    </View>
  );
}

export default function Review() {
  const { draftId, receiptId } = useLocalSearchParams<{ draftId?: string; receiptId?: string }>();
  const { db, settings, notifyDataChanged, organizationId, session } = useApp();
  const { start: startScan } = useStartScan();
  const money = useMoney();
  const pending = useMemo(() => getDraft(draftId), [draftId]);
  const isEdit = !!receiptId;

  const [form, setForm] = useState<Form | null>(
    pending ? toForm(pending.draft, null, pending.draft.sources ?? initialSources(pending.draft)) : null,
  );
  const [voucherImageUri, setVoucherImageUri] = useState<string | null>(pending?.voucherImageUri ?? null);
  const [imageUri, setImageUri] = useState<string | null>(pending?.imageUri ?? null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [showRaw, setShowRaw] = useState(false);
  const [original, setOriginal] = useState<{ rawText: string; source: ReceiptDraft['source'] }>({
    rawText: pending?.draft.rawText ?? '',
    source: pending?.draft.source ?? 'manual',
  });

  useEffect(() => {
    if (!isEdit || !receiptId) return;
    getReceipt(db, receiptId)
      .then((r) => {
        if (!r) return setLoadError('This receipt no longer exists.');
        if (!session || r.ownerUserId !== session.user.id) return setLoadError('This receipt belongs to a different account.');
        setOriginal({ rawText: r.rawText, source: r.source });
        setImageUri(r.imageUri);
        setVoucherImageUri(r.voucherImageUri ?? null);
        setForm(toForm(r, r.note, r.sources ?? initialSources({ ...r, currencyDetected: true })));
      })
      .catch((e: Error) => setLoadError(e.message));
  }, [db, isEdit, receiptId, session]);

  const parsed = useMemo(() => {
    if (!form) return null;
    return {
      merchant: form.merchant.trim() || null,
      date: form.date.trim() || null,
      currency: form.currency,
      rawText: original.rawText,
      dateCandidates: form.dateCandidates,
      subtotal: parseUserAmount(form.subtotal),
      discount: parseUserAmount(form.discount),
      voucher: parseUserAmount(form.voucher),
      vat: parseUserAmount(form.vat),
      total: parseUserAmount(form.total),
      vatStatus: form.vatStatus,
      vatTreatment: form.vatTreatment,
      vatLines: form.vatLines,
    };
  }, [form, original.rawText]);

  const fieldErrors = useMemo(() => {
    if (!form) return {};
    const bad = (s: string) => s.trim() !== '' && parseUserAmount(s) === null;
    return {
      subtotal: bad(form.subtotal) ? 'Enter an amount like 12.50' : null,
      voucher: bad(form.voucher) ? 'Enter an amount like 0.90' : null,
      discount: bad(form.discount) ? 'Enter an amount like 1.50' : null,
      vat: bad(form.vat) ? 'Enter an amount like 2.30' : null,
      total: bad(form.total) ? 'Enter an amount like 15.00' : null,
      date: form.date.trim() && !isValidIsoDate(form.date.trim()) ? 'Use the format YYYY-MM-DD' : null,
    };
  }, [form]);

  const issues = useMemo(() => (parsed ? validateReceipt(parsed, { region: settings.region }) : []), [parsed, settings.region]);

  if (loadError) return <Screen><Header title="Review receipt" back /><ErrorState message={loadError} /></Screen>;
  if (!form || !parsed) {
    if (!isEdit && !pending) {
      return (
        <Screen>
          <Header title="Review receipt" back />
          <ErrorState message="This scan is no longer available. Please scan the receipt again." onRetry={() => startScan({ replace: true })} />
        </Screen>
      );
    }
    return <LoadingState />;
  }

  /** Run the derivation rules over the form; printed and typed values are never overwritten. */
  const deriveForm = (f: Form): Form => {
    if (!f.date.trim() && !f.merchant.trim() && !f.total.trim() && f.vatLines.length === 0) return f;
    const base: ReceiptDraft = {
      merchant: f.merchant.trim() || null,
      date: f.date.trim() || null,
      currency: f.currency,
      currencyDetected: f.sources.currency === 'printed' || f.sources.currency === 'verified',
      sources: f.sources,
      subtotal: parseUserAmount(f.subtotal),
      discount: parseUserAmount(f.discount),
      voucher: parseUserAmount(f.voucher),
      vat: parseUserAmount(f.vat),
      total: parseUserAmount(f.total),
      vatStatus: f.vatStatus,
      vatTreatment: f.vatTreatment,
      vatLines: f.vatLines,
      confidence: { merchant: 'none', date: 'none', total: 'none', vat: 'none' },
      notes: [],
      rawText: original.rawText,
      source: 'manual',
    };
    const d = deriveDraftValues(base, { region: settings.region });
    const keep = (next: number | null, current: string) => (next === null ? current : toInputString(next));
    return {
      ...f,
      subtotal: keep(d.subtotal, f.subtotal),
      vat: keep(d.vat, f.vat),
      total: keep(d.total, f.total),
      vatStatus: d.vatStatus,
      vatLines: d.vatLines,
      sources: d.sources,
    };
  };

  const recalc = () => setForm((f) => (f ? deriveForm(f) : f));

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((f) => {
      if (!f) return f;
      const sourceKey = SOURCE_KEY[key];
      const next = sourceKey ? { ...f, sources: { ...f.sources, [sourceKey]: 'verified' as ValueSource } } : f;
      // Editing the date is the user's decision; the printed-date conflict is resolved.
      if (key === 'date') return { ...next, date: value as Form['date'], dateCandidates: undefined };
      return { ...next, [key]: value };
    });

  const onVatChange = (text: string) => {
    setForm((f) => {
      if (!f) return f;
      let status = f.vatStatus;
      // A VAT figure typed by the user is read off the receipt; clearing it means unknown.
      if (text.trim() === '') status = 'not_identified';
      else if (status === 'not_identified') status = 'printed';
      return {
        ...f,
        vat: text,
        vatStatus: status,
        vatTreatment: status === 'not_identified' ? 'unknown' : f.vatTreatment,
        sources: { ...f.sources, vat: text.trim() === '' ? 'unidentified' : 'verified' },
      };
    });
  };

  /**
   * Replace the VAT breakdown and re-derive dependants. A total VAT that was itself
   * calculated must be cleared so it is re-summed from the new lines; a printed
   * total VAT is never touched.
   */
  const withVatLines = (f: Form, vatLines: VatLine[]): Form => {
    const calculatedVat = f.vatStatus === 'calculated' || f.sources.vat === 'calculated';
    return deriveForm({
      ...f,
      vatLines,
      ...(calculatedVat
        ? { vat: '', vatStatus: 'not_identified' as VatStatus, sources: { ...f.sources, vat: 'unidentified' as ValueSource } }
        : {}),
    });
  };

  const updateVatLine = (index: number, line: VatLine) => {
    setForm((f) => {
      if (!f) return f;
      const vatLines = f.vatLines.map((l, i) => (i === index ? { ...line, source: 'verified' as const, rateSource: 'verified' as const } : l));
      return withVatLines(f, vatLines);
    });
  };

  const setStatus = (s: VatStatus) => {
    setForm((f) => {
      if (!f) return f;
      if (s === 'not_identified') {
        return { ...f, vatStatus: s, vat: '', vatTreatment: 'unknown', vatLines: [], sources: { ...f.sources, vat: 'unidentified' } };
      }
      return { ...f, vatStatus: s, sources: { ...f.sources, vat: s === 'estimated' ? 'estimated' : 'verified' } };
    });
  };

  const estimate = (rateBp: number) => {
    const total = parseUserAmount(form.total);
    if (total === null) {
      Alert.alert('Enter the total first', 'VAT can only be estimated from a known total.');
      return;
    }
    const v = vatFromGross(total, rateBp);
    setForm((f) =>
      f
        ? {
            ...f,
            vat: toInputString(v),
            vatStatus: 'estimated',
            vatTreatment: rateBp === 0 ? 'zero_rated' : 'standard',
            vatLines: [{ code: null, rateBp, net: total - v, vat: v, gross: total, source: 'estimated', rateSource: 'estimated' }],
            sources: { ...f.sources, vat: 'estimated' },
          }
        : f,
    );
  };

  const canSave = !hasBlockingIssues(issues) && !Object.values(fieldErrors).some(Boolean) && !saving;

  const save = async () => {
    // Ref guard guarantees one insert even if two taps land before state updates.
    if (!canSave || parsed.total === null || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const input: ReceiptInput = {
        ...parsed,
        total: parsed.total,
        vat: parsed.vatStatus === 'not_identified' ? null : parsed.vat,
        rawText: original.rawText,
        source: isEdit ? original.source : pending?.draft.source ?? 'manual',
        imageUri,
        voucherImageUri,
        note: form.note.trim() || null,
        sources: form.sources,
        dateCandidates: form.dateCandidates,
      };
      const ownership = {
        ownerUserId: session?.user.id ?? null,
        organizationId,
        cloudSyncStatus: session ? 'pending' as const : 'local_only' as const,
      };
      if (isEdit && receiptId) {
        await updateReceipt(db, receiptId, input, new Date().toISOString(), ownership);
        notifyDataChanged();
        router.back();
      } else {
        const id = newId();
        const stored = imageUri ? persistReceiptImage(imageUri, id) : null;
        const storedVoucher = voucherImageUri ? persistReceiptImage(voucherImageUri, id + '-voucher') : null;
        try {
          if (voucherImageUri && (!storedVoucher || !stored)) throw new Error('Could not store both photos. Check available storage and try again.');
          await insertReceipt(db, { ...input, imageUri: stored, voucherImageUri: storedVoucher }, id, new Date().toISOString(), ownership);
        } catch (error) {
          deleteReceiptImage(stored);
          deleteReceiptImage(storedVoucher);
          throw error;
        }
        dropDraft(draftId);
        notifyDataChanged();
        router.dismissTo('/');
        router.push({ pathname: '/receipt/[id]', params: { id } });
      }
    } catch (e) {
      Alert.alert('Could not save', (e as Error).message || 'Please try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const discard = () => {
    if (isEdit) return router.back();
    Alert.alert('Discard this receipt?', 'The scan will not be saved.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          dropDraft(draftId);
          router.dismissTo('/');
        },
      },
    ]);
  };

  const conf = pending?.draft.confidence;
  // Payment validation is live, so don't repeat a stale parser warning after edits.
  const notes = (pending?.draft.notes ?? []).filter(note => !note.startsWith('The payments on this receipt'));
  const errors = issues.filter((i) => i.severity === 'error');
  const warnings = issues.filter((i) => i.severity === 'warning');
  const infos = issues.filter((i) => i.severity === 'info');
  const meta = VAT_STATUS_META[form.vatStatus];
  const treatment = VAT_TREATMENT_LABEL[form.vatTreatment];
  const symbol = CURRENCIES.find((c) => c.code === form.currency)?.symbol ?? form.currency;
  const rates = CURRENT_VAT_RATES_BP[settings.region];

  return (
    <Screen
      keyboard
      footer={
        <View style={{ flexDirection: 'row', gap: spacing.sm }}>
          <Button label={isEdit ? 'Cancel' : 'Discard'} variant="secondary" size="lg" onPress={discard} />
          <Button
            label={isEdit ? 'Save changes' : 'Confirm & save'}
            icon="checkmark"
            size="lg"
            style={{ flex: 1 }}
            loading={saving}
            disabled={!canSave}
            onPress={save}
            accessibilityHint={canSave ? undefined : 'Fix the highlighted problems first'}
          />
        </View>
      }
    >
      <Header
        title={isEdit ? 'Edit receipt' : 'Review receipt'}
        subtitle={isEdit ? undefined : 'Check the details we found'}
        back
      />

      {imageUri ? (
        <Card padded={false} style={{ overflow: 'hidden' }}>
          <View style={{ height: 260, backgroundColor: colors.surfaceSunken }}>
            <ReceiptPhotos uri={imageUri} voucherUri={voucherImageUri} />
          </View>
        </Card>
      ) : null}

      {errors.length ? (
        <Notice tone="danger" title="Needs attention">
          {errors.map((e) => e.message).join('\n')}
        </Notice>
      ) : null}
      {warnings.length ? (
        <Notice tone="warning" title="Please review these values">
          {warnings.map((e) => e.message).join('\n')}
        </Notice>
      ) : null}
      {!isEdit && notes.length ? <Notice tone="info">{notes.join('\n')}</Notice> : null}

      <SectionTitle title="Details" />
      <Card>
        <View style={{ gap: spacing.lg }}>
          <Field
            label="Merchant"
            value={form.merchant}
            onChangeText={(t) => set('merchant', t)}
            placeholder="Shop name"
            hint={sourceLabel(form.sources.merchant) ?? (conf ? CONFIDENCE_LABEL[conf.merchant] : undefined)}
            autoCapitalize="words"
            returnKeyType="next"
          />
          <View style={{ flexDirection: 'row', gap: spacing.md, alignItems: 'flex-start' }}>
            <Field
              label="Date"
              value={form.date}
              onChangeText={(t) => set('date', t)}
              placeholder="YYYY-MM-DD"
              error={fieldErrors.date}
              hint={sourceLabel(form.sources.date) ?? (conf ? CONFIDENCE_LABEL[conf.date] : undefined)}
              keyboardType="numbers-and-punctuation"
              maxLength={10}
            />
            {!form.date ? (
              <View style={{ paddingTop: 22 }}>
                <Button label="Today" variant="secondary" onPress={() => set('date', todayIso())} />
              </View>
            ) : null}
          </View>
          <View style={{ gap: spacing.xs }}>
            <AppText variant="label" tone="muted">
              Currency{pending && !pending.draft.currencyDetected && !isEdit ? ' (not printed, using your default)' : ''}
            </AppText>
            <View style={{ flexDirection: 'row', gap: spacing.sm }}>
              {CURRENCIES.map((c) => (
                <Chip key={c.code} label={`${c.symbol} ${c.code}`} selected={form.currency === c.code} onPress={() => set('currency', c.code)} />
              ))}
            </View>
          </View>
        </View>
      </Card>

      <SectionTitle title="Amounts" />
      <Card>
        <View style={{ gap: spacing.lg }}>
          <Field
            label="Total paid"
            value={form.total}
            onChangeText={(t) => set('total', t)}
            prefix={symbol}
            placeholder="0.00"
            keyboardType="decimal-pad"
            error={fieldErrors.total}
            hint={sourceLabel(form.sources.total) ?? (conf ? CONFIDENCE_LABEL[conf.total] : undefined)}
            onBlur={recalc}
            style={{ fontFamily: 'Inter_600SemiBold', fontSize: 17 }}
          />
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <Field label="Subtotal" value={form.subtotal} onChangeText={(t) => set('subtotal', t)} onBlur={recalc} prefix={symbol} placeholder="Optional" keyboardType="decimal-pad" error={fieldErrors.subtotal} hint={sourceLabel(form.sources.subtotal)} />
            <Field label="Discount" value={form.discount} onChangeText={(t) => set('discount', t)} onBlur={recalc} prefix={symbol} placeholder="None" keyboardType="decimal-pad" error={fieldErrors.discount} hint={form.discount.trim() ? sourceLabel(form.sources.discount) : undefined} />
          </View>
          <View style={{ flexDirection: 'row', gap: spacing.md }}>
            <Field label="Voucher" value={form.voucher} onChangeText={(t) => set('voucher', t)} prefix={symbol} placeholder="None" keyboardType="decimal-pad" error={fieldErrors.voucher} hint={form.voucher.trim() ? 'Included in total' : undefined} />
            <Field label="VAT" value={form.vat} onChangeText={onVatChange} onBlur={recalc} prefix={symbol} placeholder="Unknown" keyboardType="decimal-pad" error={fieldErrors.vat} hint={sourceLabel(form.sources.vat) ?? (conf ? CONFIDENCE_LABEL[conf.vat] : undefined)} />
          </View>
          {parsed.voucher !== null && parsed.voucher > 0 && parsed.total !== null && parsed.voucher <= parsed.total ? (
            <AppText variant="caption" tone="muted">
              {money(parsed.voucher, form.currency)} voucher + {money(parsed.total - parsed.voucher, form.currency)} other payment
            </AppText>
          ) : null}
        </View>
      </Card>

      <SectionTitle title="VAT source" />
      <Card>
        <View style={{ gap: spacing.md }}>
          <View style={styles.statusGrid}>
            {(Object.keys(VAT_STATUS_META) as VatStatus[]).map((s) => {
              const m = VAT_STATUS_META[s];
              const on = form.vatStatus === s;
              return (
                <Pressable
                  key={s}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: on }}
                  accessibilityLabel={`${m.label}. ${m.description}`}
                  onPress={() => setStatus(s)}
                  style={[styles.statusOpt, on && { borderColor: m.fg, backgroundColor: m.bg }]}
                >
                  <Icon name={m.icon} size={16} color={on ? m.fg : colors.inkSubtle} />
                  <AppText variant="label" style={{ color: on ? m.fg : colors.ink, flex: 1 }}>
                    {m.label.replace('VAT ', '').replace(/^./, (c) => c.toUpperCase())}
                  </AppText>
                </Pressable>
              );
            })}
          </View>
          <AppText variant="caption" tone="muted">
            {meta.description}
            {treatment ? ` · ${treatment}` : ''}
          </AppText>

          {form.vatLines.length ? (
            <View style={{ gap: spacing.md }}>
              {form.vatLines.map((l, i) => (
                <VatLineEditor
                  key={`${i}-${l.rateBp}-${l.net}-${l.vat}-${l.gross}`}
                  line={l}
                  index={i}
                  onChange={(next) => updateVatLine(i, next)}
                  onRemove={() => {
                    setForm((f) => (f ? withVatLines(f, f.vatLines.filter((_, k) => k !== i)) : f));
                  }}
                />
              ))}
            </View>
          ) : null}

          {rates.length ? (
            <View style={{ gap: spacing.sm }}>
              <AppText variant="label" tone="muted">
                No VAT printed? Estimate from a single rate on the total:
              </AppText>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm }}>
                {rates.map((r) => (
                  <Chip key={r} label={formatRate(r)} onPress={() => estimate(r)} icon="calculator-outline" />
                ))}
              </View>
              <AppText variant="caption" tone="subtle">
                Only use this if every purchase on the receipt has the same rate. Estimated VAT is labelled as such.
              </AppText>
            </View>
          ) : null}
        </View>
      </Card>

      <SectionTitle title="Note" />
      <Card>
        <Field label="Note (optional)" value={form.note} onChangeText={(t) => set('note', t)} placeholder="e.g. Business lunch" multiline />
      </Card>

      {infos.length ? (
        <View style={{ gap: spacing.xs }}>
          {infos.map((i) => (
            <AppText key={i.code} variant="caption" tone="muted">
              {i.message}
            </AppText>
          ))}
        </View>
      ) : null}

      {original.rawText ? (
        <Card tone="sunken">
          <Pressable accessibilityRole="button" onPress={() => setShowRaw((s) => !s)} style={styles.rawToggle}>
            <AppText variant="label">Recognised text</AppText>
            <Icon name={showRaw ? 'chevron-up' : 'chevron-down'} size={16} color={colors.inkMuted} />
          </Pressable>
          {showRaw ? (
            <AppText variant="caption" style={{ fontFamily: 'Inter_400Regular', marginTop: spacing.sm }} selectable>
              {original.rawText}
            </AppText>
          ) : null}
        </Card>
      ) : null}

      {parsed.total !== null ? (
        <AppText variant="caption" tone="subtle" align="center">
          Saving {money(parsed.total, form.currency)}
          {parsed.vat !== null && form.vatStatus !== 'not_identified' ? ` with VAT ${money(parsed.vat, form.currency)}` : ' with VAT not identified'}
        </AppText>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  statusGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  statusOpt: {
    flexBasis: '47%',
    flexGrow: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    minHeight: 48,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surfaceSunken,
  },
  vatEdit: { gap: spacing.sm, padding: spacing.md, borderRadius: radius.md, backgroundColor: colors.surfaceSunken },
  vatTable: {
    borderRadius: radius.md,
    backgroundColor: colors.surfaceSunken,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: colors.border,
  },
  vatRow: { flexDirection: 'row', alignItems: 'center', minHeight: 36 },
  vatCell: { flex: 1 },
  rawToggle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44 },
});
