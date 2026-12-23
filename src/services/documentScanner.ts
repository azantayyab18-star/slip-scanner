import { Platform, TurboModuleRegistry } from 'react-native';

/**
 * Native document scanner: Google ML Kit Document Scanner on Android, VisionKit on iOS.
 * It finds the slip's edges, captures automatically, then crops and straightens it.
 * Only present in a development/production build (not Expo Go, web or tests).
 */
export function isDocumentScannerAvailable(): boolean {
  return Platform.OS !== 'web' && TurboModuleRegistry.get('DocumentScanner') != null;
}

export class ScannerUnavailableError extends Error {}

/** Opens the scanner; resolves with the cropped pages, or null if the user cancelled. */
export async function scanReceiptDocument(): Promise<string[] | null> {
  if (!isDocumentScannerAvailable()) throw new ScannerUnavailableError('Document scanner not available in this build.');
  // Loaded lazily: the package looks its native module up on import.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { default: DocumentScanner, ResponseType } = require('react-native-document-scanner-plugin') as typeof import('react-native-document-scanner-plugin');
  const res = await DocumentScanner.scanDocument({
    maxNumDocuments: 1,
    croppedImageQuality: 90,
    responseType: ResponseType.ImageFilePath,
  });
  if (res.status === 'cancel') return null;
  const pages = res.scannedImages?.filter(Boolean);
  if (!pages?.length) throw new ScannerUnavailableError('Scanner returned no images.');
  return pages.map((path) => /^(file|content):\/\//.test(path) ? path : `file://${path}`);
}
