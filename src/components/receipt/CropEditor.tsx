import { File } from 'expo-file-system';
import { Image } from 'expo-image';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { fitReceipt, FULL_RECEIPT, moveCropCorner, toPixelCrop, type Corner, type CropBounds, type Size } from '@/domain/receiptCrop';
import { prepareReceiptPhoto, saveReceiptCrop } from '@/services/receiptCrop';
import { colors, spacing } from '@/theme/tokens';

const HANDLE = 44;
const CORNERS = [
  ['topLeft', 'Top left'],
  ['topRight', 'Top right'],
  ['bottomLeft', 'Bottom left'],
  ['bottomRight', 'Bottom right'],
] as const;
const DIRECTIONS = [
  { name: 'left', label: 'Move left', dx: -5, dy: 0 },
  { name: 'right', label: 'Move right', dx: 5, dy: 0 },
  { name: 'up', label: 'Move up', dx: 0, dy: -5 },
  { name: 'down', label: 'Move down', dx: 0, dy: 5 },
];

function deleteTemporaryPhoto(uri: string) {
  try {
    new File(uri).delete();
  } catch {
    // The file is in the app cache and may already have been evicted.
  }
}

function CropHandle({ corner, label, bounds, preview, disabled, onChange }: {
  corner: Corner;
  label: string;
  bounds: CropBounds;
  preview: Size;
  disabled: boolean;
  onChange: (next: CropBounds) => void;
}) {
  const start = useRef<{ bounds: CropBounds; x: number; y: number } | null>(null);
  const x = (corner.endsWith('Left') ? bounds.left : bounds.right) * preview.width;
  const y = (corner.startsWith('top') ? bounds.top : bounds.bottom) * preview.height;

  return (
    <View
      onStartShouldSetResponder={() => !disabled}
      onResponderGrant={({ nativeEvent }) => {
        start.current = { bounds, x: nativeEvent.pageX, y: nativeEvent.pageY };
      }}
      onResponderMove={({ nativeEvent }) => {
        const origin = start.current;
        if (disabled || !origin || nativeEvent.touches.length !== 1) return;
        onChange(moveCropCorner(origin.bounds, corner, nativeEvent.pageX - origin.x, nativeEvent.pageY - origin.y, preview));
      }}
      onResponderRelease={() => { start.current = null; }}
      onResponderTerminate={() => { start.current = null; }}
      accessible
      accessibilityLabel={label + ' crop corner'}
      accessibilityState={{ disabled }}
      accessibilityActions={DIRECTIONS.map(({ name, label }) => ({ name, label }))}
      onAccessibilityAction={({ nativeEvent }) => {
        const direction = DIRECTIONS.find(({ name }) => name === nativeEvent.actionName);
        if (direction && !disabled) onChange(moveCropCorner(bounds, corner, direction.dx, direction.dy, preview));
      }}
      style={[styles.handle, { left: x - HANDLE / 2, top: y - HANDLE / 2 }]}
    >
      <View style={styles.handleDot} />
    </View>
  );
}

export function CropEditor({ uri, onCancel, onConfirm }: {
  uri: string;
  onCancel: () => void;
  onConfirm: (uri: string) => void;
}) {
  const [photo, setPhoto] = useState<Awaited<ReturnType<typeof prepareReceiptPhoto>> | null>(null);
  const [viewport, setViewport] = useState<Size>({ width: 0, height: 0 });
  const [bounds, setBounds] = useState(FULL_RECEIPT);
  const [error, setError] = useState<string | undefined>(() => uri ? undefined : 'No photo was provided. Go back and try again.');
  const [attempt, setAttempt] = useState(0);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);
  const active = useRef(false);

  useEffect(() => {
    active.current = true;
    let cancelled = false;
    let tempUri: string | undefined;
    if (uri) {
      void prepareReceiptPhoto(uri).then((result) => {
        if (cancelled) {
          deleteTemporaryPhoto(result.uri);
          return;
        }
        tempUri = result.uri;
        setPhoto(result);
      }).catch(() => {
        if (!cancelled) setError('Could not open this photo. Try again or take a new one.');
      });
    }
    return () => {
      active.current = false;
      cancelled = true;
      if (tempUri) deleteTemporaryPhoto(tempUri);
    };
  }, [attempt, uri]);

  const preview = useMemo(() => photo ? fitReceipt(photo, viewport) : null, [photo, viewport]);
  const retry = () => {
    setPhoto(null);
    setError(undefined);
    setReady(false);
    setAttempt((n) => n + 1);
  };
  const confirm = async () => {
    if (!photo || !ready || submitting.current) return;
    submitting.current = true;
    setBusy(true);
    setError(undefined);
    try {
      const cropped = await saveReceiptCrop(photo.uri, toPixelCrop(bounds, photo));
      if (!active.current) {
        deleteTemporaryPhoto(cropped.uri);
        return;
      }
      onConfirm(cropped.uri);
    } catch {
      if (!active.current) return;
      submitting.current = false;
      setBusy(false);
      setError('Could not save the crop. Adjust the corners and try again.');
    }
  };

  return (
    <SafeAreaView style={styles.root} edges={['top', 'bottom']}>
      <View style={styles.bar}>
        <IconButton icon="close" label="Cancel crop" tone="inverse" disabled={busy} onPress={onCancel} />
        <AppText variant="heading" tone="inverse">Crop receipt</AppText>
        <View style={{ width: 48 }} />
      </View>
      <View testID="receipt-crop-stage" style={styles.stage} onLayout={({ nativeEvent: { layout } }) => {
        const width = Math.max(0, layout.width - HANDLE);
        const height = Math.max(0, layout.height - HANDLE);
        setViewport((size) => size.width === width && size.height === height ? size : { width, height });
      }}>
        {photo && preview && preview.width > 0 && preview.height > 0 ? (
          <View style={preview}>
            <Image
              source={{ uri: photo.uri }}
              style={StyleSheet.absoluteFill}
              contentFit="contain"
              cachePolicy="none"
              accessibilityLabel="Receipt photo to crop"
              onLoad={() => setReady(true)}
              onError={() => {
                setReady(false);
                setError('Could not preview this photo. Try opening it again.');
              }}
            />
            {ready ? <>
              <View pointerEvents="none" style={StyleSheet.absoluteFill}>
                <View style={[styles.shade, { left: 0, right: 0, top: 0, height: bounds.top * preview.height }]} />
                <View style={[styles.shade, { left: 0, right: 0, bottom: 0, height: (1 - bounds.bottom) * preview.height }]} />
                <View style={[styles.shade, { left: 0, top: bounds.top * preview.height, bottom: (1 - bounds.bottom) * preview.height, width: bounds.left * preview.width }]} />
                <View style={[styles.shade, { right: 0, top: bounds.top * preview.height, bottom: (1 - bounds.bottom) * preview.height, width: (1 - bounds.right) * preview.width }]} />
                <View style={[styles.outline, {
                  left: bounds.left * preview.width,
                  top: bounds.top * preview.height,
                  width: (bounds.right - bounds.left) * preview.width,
                  height: (bounds.bottom - bounds.top) * preview.height,
                }]} />
              </View>
              {CORNERS.map(([corner, label]) => (
                <CropHandle key={corner} corner={corner} label={label} bounds={bounds} preview={preview} disabled={busy} onChange={setBounds} />
              ))}
            </> : null}
          </View>
        ) : error ? null : <ActivityIndicator color={colors.inkInverse} />}
      </View>
      <AppText variant="label" tone="inverse" align="center" accessibilityLiveRegion="polite" style={styles.hint}>
        {error ?? 'Drag the corners around one receipt. Keep the date and totals inside.'}
      </AppText>
      <View style={styles.actions}>
        {error && !ready && uri ? <Button label="Try again" variant="secondary" onPress={retry} style={{ flex: 1 }} /> : null}
        {ready ? <Button label="Reset" variant="secondary" disabled={busy} onPress={() => setBounds(FULL_RECEIPT)} style={{ flex: 1 }} /> : null}
        <Button label="Apply crop" icon="checkmark" disabled={!ready} loading={busy} onPress={confirm} style={{ flex: 2 }} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.camera },
  bar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg },
  stage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  shade: { position: 'absolute', backgroundColor: 'rgba(0,0,0,0.65)' },
  outline: { position: 'absolute', borderWidth: 2, borderColor: '#fff' },
  handle: { position: 'absolute', width: HANDLE, height: HANDLE, alignItems: 'center', justifyContent: 'center' },
  handleDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: colors.camera, backgroundColor: '#fff' },
  hint: { marginHorizontal: spacing.lg, marginBottom: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.sm, marginHorizontal: spacing.lg, marginBottom: spacing.md },
});
