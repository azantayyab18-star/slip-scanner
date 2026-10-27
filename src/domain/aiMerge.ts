import { parseAmount, parseRateBp, type Minor } from './money';
import { findAmounts } from './parser/tokens';
import { isValidIsoDate } from './parser/dates';
import type { ReceiptDraft, ReceiptItem, VatLine } from './types';

/** Shape returned by the optional AI backend. Amounts are decimal strings as printed. */
export interface AiReceipt {
  merchant?: string | null;
  date?: string | null;
  currency?: string | null;
  subtotal?: string | null;
  discount?: string | null;
  vat?: string | null;
  total?: string | null;
  items?: { description?: string; amount?: string; quantity?: number | null }[] | null;
  vatLines?: { rate?: string | null; net?: string | null; vat?: string | null; gross?: string | null }[] | null;
}

/**
 * Accept an AI-proposed amount only if that exact amount is printed somewhere
 * in the OCR text. This blocks hallucinated figures from reaching the user.
 */
function verifiedAmount(value: string | null | undefined, printed: Set<Minor>): Minor | null {
  if (value === null || value === undefined) return null;
  const v = parseAmount(String(value));
  if (v === null) return null;
  return printed.has(Math.abs(v)) ? v : null;
}

export function mergeAiResult(base: ReceiptDraft, ai: AiReceipt): { draft: ReceiptDraft; accepted: string[]; rejected: string[] } {
  const printed = new Set<Minor>();
  for (const row of base.rawText.split('\n')) for (const a of findAmounts(row)) printed.add(Math.abs(a.value));
  const textUp = base.rawText.toUpperCase();
  const accepted: string[] = [];
  const rejected: string[] = [];
  const d: ReceiptDraft = { ...base, items: [...base.items], vatLines: [...base.vatLines], notes: [...base.notes] };

  const takeAmount = (field: 'total' | 'subtotal' | 'vat' | 'discount', value: string | null | undefined) => {
    if (d[field] !== null && !(field === 'total' && d.confidence.total === 'low')) return;
    if (value === null || value === undefined) return;
    const v = verifiedAmount(value, printed);
    if (v === null) {
      rejected.push(field);
      return;
    }
    d[field] = v;
    accepted.push(field);
  };

  takeAmount('total', ai.total);
  if (accepted.includes('total')) d.confidence = { ...d.confidence, total: 'medium' };
  takeAmount('subtotal', ai.subtotal);
  takeAmount('discount', ai.discount);
  if (d.discount !== null) d.discount = Math.abs(d.discount); // printed as "-1.50" on many receipts
  if (d.vat === null) {
    takeAmount('vat', ai.vat);
    if (accepted.includes('vat')) {
      d.vatStatus = 'printed';
      d.confidence = { ...d.confidence, vat: 'medium' };
    }
  }

  if (!d.merchant && ai.merchant?.trim()) {
    // The merchant name must be visible in the text to be accepted.
    const name = ai.merchant.trim();
    if (textUp.includes(name.toUpperCase().slice(0, Math.min(name.length, 12)))) {
      d.merchant = name.slice(0, 60);
      d.confidence = { ...d.confidence, merchant: 'medium' };
      accepted.push('merchant');
    } else rejected.push('merchant');
  }
  if (!d.date && ai.date && isValidIsoDate(ai.date)) {
    d.date = ai.date;
    d.confidence = { ...d.confidence, date: 'low' };
    accepted.push('date');
  }

  if (!d.items.length && ai.items?.length) {
    const items: ReceiptItem[] = [];
    for (const it of ai.items) {
      const amount = verifiedAmount(it.amount, printed);
      if (amount === null || !it.description?.trim()) continue;
      items.push({ description: it.description.trim().slice(0, 80), amount, quantity: it.quantity ?? null, unitPrice: null, vatCode: null });
    }
    if (items.length) {
      d.items = items;
      accepted.push('items');
    }
  }

  if (!d.vatLines.length && ai.vatLines?.length) {
    const lines: VatLine[] = [];
    for (const l of ai.vatLines) {
      const rateBp = l.rate ? parseRateBp(l.rate.includes('%') ? l.rate : `${l.rate}%`) : null;
      const vat = verifiedAmount(l.vat, printed);
      if (vat === null) continue;
      lines.push({ code: null, rateBp, net: verifiedAmount(l.net, printed), vat, gross: verifiedAmount(l.gross, printed), source: 'printed' });
    }
    if (lines.length) {
      d.vatLines = lines;
      accepted.push('vatLines');
    }
  }

  if (accepted.length) {
    d.source = 'ocr_ai';
    d.notes.push(`AI assistance filled: ${accepted.join(', ')}. Each amount was checked against the receipt text.`);
  }
  if (rejected.length) {
    d.notes.push(`AI suggestions not found on the receipt were discarded: ${rejected.join(', ')}.`);
  }
  return { draft: d, accepted, rejected };
}
