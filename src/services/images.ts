import { Directory, File, Paths } from 'expo-file-system';

const receiptsDir = () => new Directory(Paths.document, 'receipts');

/** Copy a captured/imported image into app storage so it survives cache clearing. */
export function persistReceiptImage(sourceUri: string, receiptId: string): string | null {
  try {
    const dir = receiptsDir();
    if (!dir.exists) dir.create({ intermediates: true });
    const ext = (sourceUri.match(/\.(jpe?g|png|heic|webp)(?:\?|$)/i)?.[1] ?? 'jpg').toLowerCase();
    const target = new File(dir, `${receiptId}.${ext}`);
    if (target.uri === sourceUri) return target.uri;
    if (target.exists) target.delete();
    new File(sourceUri).copy(target);
    return target.uri;
  } catch (e) {
    console.warn('Could not store receipt image', e);
    return null;
  }
}

export function deleteReceiptImage(uri: string | null | undefined): void {
  if (!uri) return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch (e) {
    console.warn('Could not delete receipt image', e);
  }
}

export function deleteAllReceiptImages(): void {
  try {
    const dir = receiptsDir();
    if (dir.exists) dir.delete();
  } catch (e) {
    console.warn('Could not delete receipt images', e);
  }
}

export function imageExists(uri: string | null | undefined): boolean {
  if (!uri) return false;
  try {
    return new File(uri).exists;
  } catch {
    return false;
  }
}
