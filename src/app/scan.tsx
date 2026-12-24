import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CropEditor } from '@/components/receipt/CropEditor';
import { AppText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { scanReceiptDocument } from '@/services/documentScanner';
import { useStartScan } from '@/state/useStartScan';
import { useImportPhoto } from '@/state/useImportPhoto';
import { colors, radius, spacing } from '@/theme/tokens';

const close = () => (router.canGoBack() ? router.back() : router.replace('/'));
const localPhoto = (uri: unknown): uri is string => typeof uri === 'string' && /^(file|content):/.test(uri);

function readPages(value: string) {
  try {
    const pages: unknown = JSON.parse(value);
    return Array.isArray(pages) && pages.length && pages.every(localPhoto) ? pages : null;
  } catch {
    return null;
  }
}

export default function Scan() {
  const { pages, imported, fullPhoto } = useLocalSearchParams();
  const { start, busy } = useStartScan();
  const { pick, busy: picking } = useImportPhoto(true);
  const capture = () => start({ replace: true, fullPhoto: true });
  if (localPhoto(fullPhoto)) {
    return <Preview key={fullPhoto} photos={[fullPhoto]} cropRequired busy={busy} onRetake={capture} />;
  }
  if (localPhoto(imported)) {
    return <Preview key={imported} photos={[imported]} cropRequired importing busy={picking} onRetake={pick} />;
  }
  const photos = typeof pages === 'string' ? readPages(pages) : null;
  if (photos) {
    return <Preview key={photos[0]} photos={photos} busy={busy} onRetake={() => start({ replace: true })} />;
  }
  return (
    <SafeAreaView style={[styles.dark, styles.center]}>
      <AppText tone="inverse" align="center" style={{ margin: spacing.lg }}>
        The document scanner couldn’t open. Try again or choose an already cropped receipt.
      </AppText>
      <Button label="Retry scan" loading={busy} onPress={() => start({ replace: true })} />
      <Button label="Take full photo" loading={busy} onPress={capture} />
      <Button label="Choose cropped photo" variant="secondary" loading={picking} onPress={pick} />
      <IconButton icon="close" label="Close scanner" tone="inverse" onPress={close} />
    </SafeAreaView>
  );
}

function documentPages(photos: string[], cropRequired = false) {
  return { photos, index: 0, cropRequired, status: 'loading' as 'loading' | 'ready' | 'failed' };
}
type DocumentPages = ReturnType<typeof documentPages>;

function DocumentPhoto({ name, doc, change }: {
  name: 'Receipt' | 'Voucher';
  doc: DocumentPages;
  change: (next: DocumentPages) => void;
}) {
  const uri = doc.photos[doc.index];
  const move = (delta: number) => change({
    ...doc, status: 'loading', index: (doc.index + delta + doc.photos.length) % doc.photos.length,
  });
  return (
    <View style={styles.previewWrap}>
      <AppText variant="label" tone="inverse" align="center">{name}</AppText>
      <Image key={uri} source={{ uri }} style={{ flex: 1 }} contentFit="contain"
        accessibilityLabel={name === 'Receipt' ? 'Captured receipt photo' : 'Captured voucher photo'}
        onDisplay={() => change({ ...doc, status: 'ready' })}
        onError={() => change({ ...doc, status: 'failed' })} />
      {doc.status === 'failed' && <AppText tone="inverse" align="center">Couldn’t load photo</AppText>}
      {doc.photos.length > 1 && (
        <View style={styles.pager}>
          <IconButton icon="chevron-back" label={name === 'Receipt' ? 'Previous page' : 'Previous voucher page'} tone="inverse" onPress={() => move(-1)} />
          <AppText tone="inverse">{doc.index + 1}/{doc.photos.length}</AppText>
          <IconButton icon="chevron-forward" label={name === 'Receipt' ? 'Next page' : 'Next voucher page'} tone="inverse" onPress={() => move(1)} />
        </View>
      )}
    </View>
  );
}

function Preview({ photos, onRetake, busy, importing, cropRequired = false }: {
  photos: string[];
  onRetake: () => void;
  busy: boolean;
  importing?: boolean;
  cropRequired?: boolean;
}) {
  const [receipt, setReceipt] = useState(() => documentPages(photos, cropRequired));
  const [ask, setAsk] = useState(!importing);
  const [voucher, setVoucher] = useState<DocumentPages | null>(null);
  const [scanning, setScanning] = useState(false);
  const [cropping, setCropping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const opening = useRef(false);
  const submitted = useRef(false);
  const disabled = busy || scanning;
  const ready = !receipt.cropRequired && receipt.status === 'ready' && (!voucher || voucher.status === 'ready');

  const rescan = async (target: 'receipt' | 'voucher') => {
    if (opening.current || busy) return;
    opening.current = true;
    setScanning(true);
    setError(null);
    try {
      const pages = await scanReceiptDocument();
      if (!pages?.length) return;
      if (target === 'receipt') setReceipt(documentPages(pages));
      else setVoucher(documentPages(pages));
      setAsk(false);
    } catch {
      setError(target === 'voucher' ? 'Voucher scan failed. Your receipt is still here.' : 'Could not retake the receipt. Both photos are still here.');
    } finally {
      opening.current = false;
      setScanning(false);
    }
  };

  const usePhoto = () => {
    if (submitted.current || disabled || !ready || ask) return;
    submitted.current = true;
    const uri = receipt.photos[receipt.index];
    const voucherUri = voucher?.photos[voucher.index];
    router.replace({ pathname: '/process', params: voucherUri ? { uri, voucherUri } : { uri } });
  };

  // Raw camera/gallery photos may contain more than one receipt. Require
  // an explicit crop before OCR; native scan pages can be corrected too.
  // Keep the voucher state separate and return to the same preview.
  if (cropping) {
    const original = receipt.photos[receipt.index];
    return <CropEditor key={original} uri={original}
      onCancel={() => setCropping(false)}
      onConfirm={(uri) => {
        setReceipt((current) => ({
          ...current,
          photos: current.photos.map((photo, i) => i === current.index ? uri : photo),
          status: 'loading',
          cropRequired: false,
        }));
        setCropping(false);
      }} />;
  }

  return (
    <SafeAreaView style={styles.dark}>
      <View style={styles.topBar}>
        <IconButton icon="close" label="Discard and close" tone="inverse" onPress={close} />
        <AppText variant="heading" tone="inverse">{voucher ? 'Check both photos' : 'Check the photo'}</AppText>
        <View style={{ width: 48 }} />
      </View>
      <View style={styles.photos}>
        <DocumentPhoto name="Receipt" doc={receipt} change={setReceipt} />
        {voucher && <DocumentPhoto name="Voucher" doc={voucher} change={setVoucher} />}
      </View>
      {error && <AppText tone="inverse" align="center">{error}</AppText>}
      {ask ? (
        <>
          <AppText variant="heading" tone="inverse" align="center" style={styles.hint}>Do you have a voucher?</AppText>
          <View style={styles.reviewBar}>
            <Button label="No" variant="secondary" size="lg" style={{ flex: 1 }} disabled={disabled}
              onPress={() => { setAsk(false); setError(null); }} />
            <Button label="Yes, scan voucher" size="lg" loading={scanning} disabled={busy} onPress={() => rescan('voucher')} />
          </View>
        </>
      ) : (
        <>
          <AppText variant="label" tone="inverse" align="center" style={styles.hint}>
            {receipt.cropRequired ? 'Crop to one receipt before continuing.' : voucher ? 'Check one receipt and one voucher; keep both totals readable.' : 'Check only one receipt is visible, including the total and payment lines.'}
          </AppText>
          <Button label="Crop receipt" variant="secondary" disabled={disabled || receipt.status !== 'ready'}
            onPress={() => { setReceipt((current) => ({ ...current, cropRequired: true })); setCropping(true); }} style={styles.cropButton} />
          {!importing && (
            <View style={styles.reviewBar}>
              <Button label={voucher ? 'Retake voucher' : 'Add voucher'} variant="secondary" style={{ flex: 1 }}
                loading={scanning} disabled={busy} onPress={() => rescan('voucher')} />
              {voucher && <IconButton icon="trash-outline" label="Remove voucher" tone="inverse" disabled={disabled}
                onPress={() => { setVoucher(null); setError(null); }} />}
            </View>
          )}
          <View style={styles.reviewBar}>
            <Button label={importing ? 'Choose again' : 'Retake'} icon="refresh" variant="secondary" size="lg"
              style={{ flex: 1 }} loading={busy} disabled={scanning} onPress={voucher ? () => rescan('receipt') : onRetake} />
            <Button label={voucher ? 'Use both' : 'Use photo'} icon="checkmark" size="lg" style={{ flex: 1 }}
              disabled={disabled || !ready} onPress={usePhoto} />
          </View>
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  dark: { flex: 1, backgroundColor: colors.camera },
  center: { alignItems: 'center', justifyContent: 'center', gap: spacing.md },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  photos: { flex: 1, flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.md, marginTop: spacing.md },
  previewWrap: { flex: 1, paddingVertical: spacing.sm, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#11161F' },
  pager: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  hint: { margin: spacing.md },
  cropButton: { marginHorizontal: spacing.lg, marginBottom: spacing.sm },
  reviewBar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
});
