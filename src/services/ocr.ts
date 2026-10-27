import TextRecognition, { TextRecognitionScript } from '@react-native-ml-kit/text-recognition';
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

/** Run Google ML Kit text recognition on-device. No data leaves the phone. */
export async function recognizeReceipt(imageUri: string): Promise<OcrResult> {
  if (!isOcrAvailable()) throw new OcrUnavailableError();
  const result = await TextRecognition.recognize(imageUri, TextRecognitionScript.LATIN);
  const lines: OcrLine[] = [];
  for (const block of result.blocks ?? []) {
    for (const line of block.lines ?? []) lines.push({ text: line.text, frame: line.frame, cornerPoints: line.cornerPoints });
  }
  const rows = lines.length ? linesToRows(lines) : (result.text ?? '').split('\n');
  return { rows, text: result.text ?? '' };
}
