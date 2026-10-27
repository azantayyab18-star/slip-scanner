import { router } from 'expo-router';
import { useCallback, useState } from 'react';
import { AI_AVAILABLE, AI_BACKEND } from '@/config/app';
import { pingAi } from '@/services/ai';
import { isDocumentScannerAvailable, scanReceiptDocument } from '@/services/documentScanner';
import { useApp } from '@/state/AppState';

/**
 * Starts a receipt scan. Uses the native document scanner (auto edge detection,
 * auto capture, crop and straighten) and opens the cropped slip for text
 * extraction. Falls back to the in-app camera if the scanner is not available
 * or fails to start (e.g. Google Play services missing).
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
      if (!isDocumentScannerAvailable()) {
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
