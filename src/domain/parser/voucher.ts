import type { ReceiptDraft } from '../types';
import { findAmounts, normalizeRow } from './tokens';

// A separately scanned voucher only supplies payment evidence. Never include
// its individual refunds, merchant, date or printed total in purchase parsing.
export function applyVoucher(draft: ReceiptDraft, rows: string[]): ReceiptDraft {
  const amounts = new Set<number>();
  const lines = rows.map(normalizeRow);
  for (const [i, line] of lines.entries()) {
    if (!/^(?:(?:grand |voucher )?total|voucher value|amount)\b/i.test(line)) continue;
    const inline = findAmounts(line);
    const tokens = inline.length ? inline : findAmounts(lines[i + 1] ?? '');
    if (tokens.length === 1 && tokens[0].value > 0) amounts.add(tokens[0].value);
  }
  const [amount] = amounts;
  if (amounts.size !== 1) {
    return { ...draft, notes: [...draft.notes, 'Could not confirm the voucher total. Check the Voucher field.'] };
  }
  if (draft.voucher && draft.voucher !== amount) {
    return { ...draft, notes: [...draft.notes, 'The voucher differs from the payment on the receipt. Check the Voucher field.'] };
  }
  return { ...draft, voucher: amount };
}
