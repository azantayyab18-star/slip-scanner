import { CameraView, useCameraPermissions, type FlashMode } from 'expo-camera';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { useRef, useState } from 'react';
import { ActivityIndicator, Linking, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText } from '@/components/ui/AppText';
import { Button, IconButton } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/Feedback';
import { useImportPhoto } from '@/state/useImportPhoto';
import { colors, radius, spacing } from '@/theme/tokens';

const FLASH_CYCLE: FlashMode[] = ['off', 'auto', 'on'];
const FLASH_ICON = { off: 'flash-off', auto: 'flash-outline', on: 'flash' } as const;

export default function Scan() {
  const [permission, requestPermission] = useCameraPermissions();
  const camera = useRef<CameraView>(null);
  const capturingRef = useRef(false);
  const usingPhotoRef = useRef(false);
  const [ready, setReady] = useState(false);
  const [flash, setFlash] = useState<FlashMode>('off');
  const [capturing, setCapturing] = useState(false);
  const [photo, setPhoto] = useState<string | null>(null);
  const [usingPhoto, setUsingPhoto] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const { pick } = useImportPhoto();

  const close = () => (router.canGoBack() ? router.back() : router.replace('/'));

  if (!permission) {
    return (
      <View style={[styles.dark, styles.center]}>
        <ActivityIndicator color={colors.inkInverse} />
      </View>
    );
  }

  if (!permission.granted) {
    const blocked = !permission.canAskAgain;
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
        <View style={{ padding: spacing.lg }}>
          <IconButton icon="close" label="Close scanner" onPress={close} />
        </View>
        <View style={{ flex: 1, justifyContent: 'center', padding: spacing.xl }}>
          <EmptyState
            icon="camera-outline"
            title={blocked ? 'Camera access is turned off' : 'Allow camera access'}
            message={
              blocked
                ? 'To scan receipts, enable camera access for this app in your system settings. You can still import a photo instead.'
                : 'The camera is used only to photograph receipts. Photos stay on your device.'
            }
            action={
              <View style={{ gap: spacing.sm }}>
                <Button
                  label={blocked ? 'Open settings' : 'Allow camera'}
                  icon={blocked ? 'settings-outline' : 'camera'}
                  size="lg"
                  fullWidth
                  onPress={() => (blocked ? Linking.openSettings() : requestPermission())}
                />
                <Button label="Import a photo instead" variant="secondary" icon="images-outline" fullWidth onPress={pick} />
              </View>
            }
          />
        </View>
      </SafeAreaView>
    );
  }

  const capture = async () => {
    // Ref guard closes the window between two taps before React re-renders.
    if (!camera.current || !ready || capturingRef.current) return;
    capturingRef.current = true;
    setCapturing(true);
    try {
      const pic = await camera.current.takePictureAsync({ quality: 0.9, shutterSound: false });
      if (pic?.uri) setPhoto(pic.uri);
    } catch (e) {
      setCameraError((e as Error).message || 'Could not take the photo. Please try again.');
    } finally {
      capturingRef.current = false;
      setCapturing(false);
    }
  };

  if (photo) {
    return (
      <View style={styles.dark}>
        <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
          <View style={styles.topBar}>
            <IconButton icon="close" label="Discard and close" tone="inverse" onPress={close} />
            <AppText variant="heading" tone="inverse">
              Check the photo
            </AppText>
            <View style={{ width: 48 }} />
          </View>
          <View style={styles.previewWrap}>
            <Image source={{ uri: photo }} style={styles.preview} contentFit="contain" accessibilityLabel="Captured receipt photo" />
          </View>
          <AppText variant="label" tone="inverse" align="center" style={{ opacity: 0.8, marginBottom: spacing.md }}>
            Is the whole receipt sharp and readable, including the totals?
          </AppText>
          <View style={styles.reviewBar}>
            <Button label="Retake" icon="refresh" variant="secondary" size="lg" style={{ flex: 1 }} onPress={() => {
              setPhoto(null);
              setUsingPhoto(false);
              usingPhotoRef.current = false;
              // The camera remounts; wait for onCameraReady again before allowing a capture.
              setReady(false);
            }} />
            <Button
              label="Use photo"
              icon="checkmark"
              size="lg"
              style={{ flex: 1 }}
              loading={usingPhoto}
              onPress={() => {
                if (!photo || usingPhotoRef.current) return;
                usingPhotoRef.current = true;
                setUsingPhoto(true);
                router.replace({ pathname: '/process', params: { uri: photo } });
              }}
            />
          </View>
        </SafeAreaView>
      </View>
    );
  }

  return (
    <View style={styles.dark}>
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing="back"
        flash={flash}
        mode="picture"
        onCameraReady={() => setReady(true)}
        onMountError={(e) => setCameraError(e.message || 'The camera could not start.')}
      />
      <SafeAreaView style={{ flex: 1 }} edges={['top', 'bottom']}>
        <View style={styles.topBar}>
          <IconButton icon="close" label="Close scanner" tone="inverse" onPress={close} />
          <AppText variant="heading" tone="inverse">
            Scan receipt
          </AppText>
          <IconButton
            icon={FLASH_ICON[flash as keyof typeof FLASH_ICON] ?? 'flash-off'}
            label={`Flash: ${flash}. Tap to change`}
            tone="inverse"
            onPress={() => setFlash((f) => FLASH_CYCLE[(FLASH_CYCLE.indexOf(f) + 1) % FLASH_CYCLE.length])}
          />
        </View>

        <View style={styles.frameArea} pointerEvents="none">
          <View style={styles.frame}>
            {(['tl', 'tr', 'bl', 'br'] as const).map((c) => (
              <View key={c} style={[styles.corner, styles[c]]} />
            ))}
          </View>
          <View style={styles.hintPill}>
            <AppText variant="label" tone="inverse">
              {cameraError ?? 'Fit the whole receipt inside the frame'}
            </AppText>
          </View>
        </View>

        <View style={styles.controls}>
          <IconButton icon="images-outline" label="Import from photos" tone="inverse" size={52} onPress={pick} />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Take photo"
            accessibilityState={{ disabled: !ready || capturing, busy: capturing }}
            disabled={!ready || capturing}
            onPress={capture}
            style={({ pressed }) => [styles.shutter, (pressed || capturing) && { transform: [{ scale: 0.94 }] }, !ready && { opacity: 0.5 }]}
          >
            {capturing ? <ActivityIndicator color={colors.ink} /> : <View style={styles.shutterInner} />}
          </Pressable>
          <View style={{ width: 52 }} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const C = 32;
const styles = StyleSheet.create({
  dark: { flex: 1, backgroundColor: colors.camera },
  center: { alignItems: 'center', justifyContent: 'center' },
  topBar: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: spacing.lg, paddingTop: spacing.sm },
  frameArea: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: spacing.xxxl, gap: spacing.lg },
  frame: { width: '100%', aspectRatio: 0.62, maxHeight: '88%' },
  corner: { position: 'absolute', width: C, height: C, borderColor: '#FFFFFF' },
  tl: { top: 0, left: 0, borderTopWidth: 3, borderLeftWidth: 3, borderTopLeftRadius: radius.md },
  tr: { top: 0, right: 0, borderTopWidth: 3, borderRightWidth: 3, borderTopRightRadius: radius.md },
  bl: { bottom: 0, left: 0, borderBottomWidth: 3, borderLeftWidth: 3, borderBottomLeftRadius: radius.md },
  br: { bottom: 0, right: 0, borderBottomWidth: 3, borderRightWidth: 3, borderBottomRightRadius: radius.md },
  hintPill: {
    backgroundColor: 'rgba(5,8,13,0.6)',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    borderRadius: radius.pill,
    borderWidth: StyleSheet.hairlineWidth * 2,
    borderColor: 'rgba(255,255,255,0.2)',
  },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-around', paddingVertical: spacing.xl },
  shutter: {
    width: 76,
    height: 76,
    borderRadius: 38,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOpacity: 0.3,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 8,
  },
  shutterInner: { width: 60, height: 60, borderRadius: 30, backgroundColor: '#FFFFFF' },
  previewWrap: { flex: 1, margin: spacing.lg, borderRadius: radius.lg, overflow: 'hidden', backgroundColor: '#11161F' },
  preview: { flex: 1 },
  reviewBar: { flexDirection: 'row', gap: spacing.sm, paddingHorizontal: spacing.lg, paddingBottom: spacing.md },
});
