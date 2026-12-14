import TextRecognition, { TextRecognitionScript } from '@react-native-ml-kit/text-recognition';
import { File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { NativeModules, Platform } from 'react-native';
import { linesToRows, type OcrLine } from '@/domain/parser/layout';

export class OcrUnavailableError extends Error {
  constructor() {
    super(
      'On-device text recognition is not available in this build. Expo Go does not include Google ML Kit: install a development build (see README).',
    );
    this.name = 'OcrUnavailableError';
  }
}

/** The ML Kit native module is only present in a development/production build, never in Expo Go or web. */
export function isOcrAvailable(): boolean {
  return Platform.OS !== 'web' && !!NativeModules.TextRecognition;
}

export interface OcrResult {
  rows: string[];
  text: string;
}

interface RawOcrExport {
  imageUri: string;
  text: string;
  rows: string[];
  lines: OcrLine[];
}

let lastRawOcr: RawOcrExport | null = null;

/** Run Google ML Kit text recognition on-device. No data leaves the phone. */
export async function recognizeReceipt(imageUri: string): Promise<OcrResult> {
  if (!isOcrAvailable()) throw new OcrUnavailableError();
  const result = await TextRecognition.recognize(imageUri, TextRecognitionScript.LATIN);
  const lines: OcrLine[] = [];
  for (const block of result.blocks ?? []) {
    for (const line of block.lines ?? []) lines.push({ text: line.text, frame: line.frame, cornerPoints: line.cornerPoints });
  }
  const rows = lines.length ? linesToRows(lines) : (result.text ?? '').split('\n');
  const text = result.text ?? '';
  // Development-only fixture capture. The raw ML Kit geometry is kept in memory
  // until the next scan, then exported as JSON from Settings.
  if (__DEV__) lastRawOcr = { imageUri, text, rows, lines };
  return { rows, text };
}

/**
 * Development builds only. Writes the last scan's raw ML Kit lines, frames and
 * corner points to a JSON file and opens the share sheet.
 *
 * This exists so parser fixtures use real device geometry. Never hand-write
 * corner points and label them verified.
 */
export async function exportLastOcrLines(): Promise<string> {
  if (!__DEV__) throw new Error('Raw OCR export is only available in development builds.');
  if (!lastRawOcr) throw new Error('Scan a receipt first, then export its OCR lines.');
  const file = new File(Paths.cache, `ocr-lines-${Date.now()}.json`);
  if (file.exists) file.delete();
  file.create();
  file.write(JSON.stringify({ exportedAt: new Date().toISOString(), ...lastRawOcr }, null, 2));
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, {
      mimeType: 'application/json',
      dialogTitle: 'Export raw ML Kit OCR lines',
      UTI: 'public.json',
    });
  }
  return file.uri;
}
