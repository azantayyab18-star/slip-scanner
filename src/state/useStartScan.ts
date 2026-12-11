import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { Platform } from 'react-native';
import { AI_AVAILABLE, AI_BACKEND } from '@/config/app';
import { pingAi } from '@/services/ai';
import { isDocumentScannerAvailable, scanReceiptDocument } from '@/services/documentScanner';
import { useApp } from '@/state/AppState';

/**
 * Starts a receipt scan.
 *
 * iOS always uses the in-app Expo Camera screen: the VisionKit document scanner
 * used by react-native-document-scanner-plugin ignores `maxNumDocuments`, so it
 * keeps accepting pages and only resolves after the user taps Save. That skips
 * the single-capture preview/confirm flow. The Expo Camera screen captures one
 * photo, previews it, then hands it to the OCR pipeline.
 *
 * Android keeps the native document scanner (ML Kit, one-page limit) and opens
 * the cropped slip for text extraction. It falls back to the in-app camera if
 * the scanner is not available or fails to start (e.g. Play services missing).
 */
export function useStartScan() {
  const [busy, setBusy] = useState(false);
  const { settings } = useApp();
  const start = useCallback(
    async (opts: { replace?: boolean } = {}) => {
      if (busy) return;
      // Free-tier hosts sleep when idle; wake the AI backend while the user is scanning.
      if (settings.aiEnabled && AI_AVAILABLE) void pingAi(AI_BACKEND);
      const go = opts.replace ? router.replace : router.push;
      // iOS: always use the single-capture Expo Camera flow. Android: keep the
      // native ML Kit scanner, which enforces the one-page limit.
      if (Platform.OS === 'ios' || !isDocumentScannerAvailable()) {
        go('/scan');
        return;
      }
      setBusy(true);
      try {
        const uri = await scanReceiptDocument();
        if (uri) go({ pathname: '/process', params: { uri } });
      } catch {
        go('/scan');
      } finally {
        setBusy(false);
      }
    },
    [busy, settings.aiEnabled],
  );
  return { start, busy };
}
