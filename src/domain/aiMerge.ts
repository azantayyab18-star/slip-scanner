import { KNOWN_VAT_RATES_BP, type SupportedRegion } from '../config/app';
import { completeVatLine, dedupeVatLines, deriveDraftValues } from './derive';
import { parseAmount, parseRateBp, type Minor } from './money';
import { readPaymentTotals } from './parser/parseReceipt';
import { findAmounts } from './parser/tokens';
import { isValidIsoDate } from './parser/dates';
import type { ReceiptDraft, VatLine } from './types';

/** Shape returned by the optional AI backend. Amounts are decimal strings as printed. */
export interface AiReceipt {
  merchant?: string | null;
  date?: string | null;
  currency?: string | null;
  subtotal?: string | null;
  discount?: string | null;
  vat?: string | null;
  total?: string | null;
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

/** A rate proposed by the AI is trusted only when the percentage is printed. */
function verifiedRate(rateBp: number, rawText: string): boolean {
  const up = rawText.replace(/\s+/g, '').toUpperCase();
  const value = rateBp / 100;
  const forms = [String(value), value.toFixed(1), value.toFixed(2)];
  return forms.some((v) => up.includes(`${v}%`) || up.includes(`${v.replace('.', ',')}%`));
}

/**
 * A date proposed by the AI must be visible in the OCR text in a common layout.
 * Amounts are checked by value; a date has many formats, so check the components.
 */
function verifiedDate(iso: string, rawText: string): boolean {
  const [year, month, day] = iso.split('-');
  if (!year || !month || !day) return false;
  const up = rawText.toUpperCase();
  const shortYear = year.slice(-2);
  const forms = [year, shortYear].flatMap((y) => [
    `${day}/${month}/${y}`,
    `${day}-${month}-${y}`,
    `${day}.${month}.${y}`,
    `${day} ${month} ${y}`,
    `${month}/${day}/${y}`,
  ]);
  if (rawText.includes(iso)) return true;
  return forms.some((form) => up.includes(form));
}

export function mergeAiResult(
  base: ReceiptDraft,
  ai: AiReceipt,
  opts: { region?: SupportedRegion } = {},
): { draft: ReceiptDraft; accepted: string[]; rejected: string[] } {
  const printed = new Set<Minor>();
  for (const row of base.rawText.split('\n')) for (const a of findAmounts(row)) printed.add(Math.abs(a.value));
  const textUp = base.rawText.toUpperCase();
  const accepted: string[] = [];
  const rejected: string[] = [];
  const d: ReceiptDraft = { ...base, vatLines: dedupeVatLines([...base.vatLines]), notes: [...base.notes] };

  const takeAmount = (field: 'total' | 'subtotal' | 'vat' | 'discount', value: string | null | undefined) => {
    if (d[field] !== null && !(field === 'total' && d.confidence.total === 'low')) return;
    if (value === null || value === undefined) return;
    const v = verifiedAmount(value, printed);
    if (v === null) {
      rejected.push(field);
      return;
    }
    if (field === 'discount' && d.voucher && Math.abs(v) === d.voucher) return;
    d[field] = v;
    // The amount was found in the OCR text, so it is printed evidence, not a guess.
    d.sources = { ...d.sources, [field]: 'printed' };
    accepted.push(field);
  };

  takeAmount('total', ai.total);
  if (accepted.includes('total')) d.confidence = { ...d.confidence, total: 'medium' };
  takeAmount('subtotal', ai.subtotal);
  if (!d.voucher && accepted.includes('total')) d.voucher = readPaymentTotals(d.rawText, d.total).voucher;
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
      d.sources = { ...d.sources, merchant: 'printed' };
      accepted.push('merchant');
    } else rejected.push('merchant');
  }
  if (!d.date && ai.date && isValidIsoDate(ai.date)) {
    if (!verifiedDate(ai.date, base.rawText)) {
      rejected.push('date');
    } else {
      d.date = ai.date;
      d.confidence = { ...d.confidence, date: 'medium' };
      d.sources = { ...d.sources, date: 'printed' };
      accepted.push('date');
    }
  }

  if (!d.vatLines.length && ai.vatLines?.length) {
    const known = KNOWN_VAT_RATES_BP[opts.region ?? 'IE'] ?? [];
    const lines: VatLine[] = [];
    for (const l of ai.vatLines) {
      const aiRate = l.rate ? parseRateBp(l.rate.includes('%') ? l.rate : `${l.rate}%`) : null;
      // Keep the AI rate only when the receipt prints it; otherwise the line may
      // still be accepted but its rate is inferred from the amounts.
      const printedRate = aiRate !== null && verifiedRate(aiRate, base.rawText) ? aiRate : null;
      if (aiRate !== null && printedRate === null) rejected.push('vatRate');
      const net = verifiedAmount(l.net, printed);
      const vat = verifiedAmount(l.vat, printed);
      const gross = verifiedAmount(l.gross, printed);
      const verifiedCount = [net, vat, gross].filter((v) => v !== null).length;
      // Accept a line only when the receipt text supports enough of it to be meaningful.
      if (verifiedCount < 2 && !(verifiedCount >= 1 && printedRate !== null)) {
        if (verifiedCount || printedRate !== null) rejected.push('vatLines');
        continue;
      }
      const completed = completeVatLine({ code: null, rateBp: printedRate, net, vat, gross, source: 'printed' }, known).line;
      if (completed.vat === null) {
        rejected.push('vatLines');
        continue;
      }
      lines.push(completed);
    }
    const unique = dedupeVatLines(lines);
    if (unique.length) {
      d.vatLines = unique;
      accepted.push('vatLines');
    }
  }

  if (accepted.length) {
    d.source = 'ocr_ai';
    d.notes.push(`AI assistance filled: ${accepted.join(', ')}. Each amount was checked against the receipt text.`);
  }
  if (rejected.length) {
    d.notes.push(`AI suggestions not found on the receipt were discarded: ${[...new Set(rejected)].join(', ')}.`);
  }
  // Complete any values that the accepted AI lines now make calculable.
  if (accepted.includes('vatLines') || accepted.includes('vat')) {
    return { draft: deriveDraftValues(d, { region: opts.region ?? 'IE' }), accepted, rejected };
  }
  return { draft: d, accepted, rejected };
}
