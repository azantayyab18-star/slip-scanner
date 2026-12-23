import { requireOptionalNativeModule } from 'expo';
import { slipOutlines } from '@/domain/slipOutlines';

const crop = requireOptionalNativeModule<{
  thumbnail(uri: string): Promise<Uint8Array>;
  rectify(uri: string, corners: number[]): Promise<string>;
}>('SlipCrop');

export const canCropFullFrame = !!crop;

export async function cropFullFrame(original: string) {
  if (crop) {
    try {
      const corners = slipOutlines(await crop.thumbnail(original));
      if (corners.length) {
        const uri = await crop.rectify(original, corners);
        return { uri, count: corners.length / 8 };
      }
    } catch {
      // Decoding or rectification failed. Keep the user's complete photo.
    }
  }
  return { uri: original, count: 0 };
}
