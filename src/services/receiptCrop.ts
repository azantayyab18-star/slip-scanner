import type { ActionCrop } from 'expo-image-manipulator';

async function renderReceipt(uri: string, crop?: ActionCrop['crop']) {
  // Resolve the native module only when opening the crop editor. Older builds
  // can still use their native document scanner and fail closed on raw photos.
  const { ImageManipulator, SaveFormat } = await import('expo-image-manipulator');
  const context = ImageManipulator.manipulate(uri, crop ? undefined : { maxWidth: 4096, maxHeight: 4096 });
  try {
    if (crop) context.crop(crop);
    const rendered = await context.renderAsync();
    try {
      return await rendered.saveAsync({ format: SaveFormat.JPEG, compress: crop ? 0.96 : 1 });
    } finally {
      rendered.release();
    }
  } finally {
    context.release();
  }
}

// Use the same orientation-normalized bytes for the onscreen preview and pixel crop.
export const prepareReceiptPhoto = (uri: string) => renderReceipt(uri);
export const saveReceiptCrop = (uri: string, crop: ActionCrop['crop']) => renderReceipt(uri, crop);
