import { router } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import { AI_AVAILABLE, AI_BACKEND } from '@/config/app';
import { pingAi } from '@/services/ai';
import { isDocumentScannerAvailable, scanReceiptDocument } from '@/services/documentScanner';
import { takeFullPhoto } from '@/services/fullPhoto';
import { useApp } from '@/state/AppState';

// Both native scanners return cropped pages. VisionKit can return multiple
// pages after Save, so let the user choose one in the preview.
export function useStartScan() {
  const opening = useRef(false);
  const [busy, setBusy] = useState(false);
  const { settings } = useApp();
  const start = useCallback(
    async (opts: { replace?: boolean; fullPhoto?: boolean } = {}) => {
      if (opening.current) return;
      opening.current = true;
      // Free-tier hosts sleep when idle; wake the AI backend while the user is scanning.
      if (settings.aiEnabled && AI_AVAILABLE) void pingAi(AI_BACKEND);
      const go = opts.replace ? router.replace : router.push;
      setBusy(true);
      try {
        if (opts.fullPhoto) {
          const fullPhoto = await takeFullPhoto();
          if (!fullPhoto) return;
          go({ pathname: '/scan', params: { fullPhoto } });
          return;
        }
        if (!isDocumentScannerAvailable()) {
          go('/scan');
          return;
        }
        const pages = await scanReceiptDocument();
        if (pages) go({ pathname: '/scan', params: { pages: JSON.stringify(pages) } });
      } catch {
        go('/scan');
      } finally {
        opening.current = false;
        setBusy(false);
      }
    },
    [settings.aiEnabled],
  );
  return { start, busy };
}
