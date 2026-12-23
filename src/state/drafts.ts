import type { ReceiptDraft } from '@/domain/types';

/**
 * In-memory hand-off between the processing and review screens. Drafts are
 * not persisted: nothing is saved until the user confirms on the review screen.
 */
interface PendingDraft {
  draft: ReceiptDraft;
  imageUri: string | null;
  voucherImageUri?: string | null;
}

const drafts = new Map<string, PendingDraft>();
let counter = 0;

export function putDraft(p: PendingDraft): string {
  const id = `d${Date.now().toString(36)}${counter++}`;
  drafts.set(id, p);
  return id;
}

export function getDraft(id: string | undefined): PendingDraft | undefined {
  return id ? drafts.get(id) : undefined;
}

export function dropDraft(id: string | undefined): void {
  if (id) drafts.delete(id);
}
