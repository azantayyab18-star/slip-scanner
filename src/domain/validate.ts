import { KNOWN_VAT_RATES_BP, type SupportedRegion } from '../config/app';
import { addDays, isValidIsoDate, todayIso } from './parser/dates';
import { formatMoney, formatRate, sum, vatFromNet, type Minor } from './money';
import type { ValidationIssue, VatLine, VatStatus } from './types';

export interface ValidatableReceipt {
  merchant: string | null;
  date: string | null;
  currency: string;
  items: { amount: Minor; description?: string }[];
  rawText?: string;
  subtotal: Minor | null;
  discount: Minor | null;
  vat: Minor | null;
  total: Minor | null;
  vatStatus: VatStatus;
  vatLines: VatLine[];
}

const tol = (v: Minor, perLine = 1) => Math.max(perLine, Math.round(Math.abs(v) * 0.01));

export function validateReceipt(
  r: ValidatableReceipt,
  opts: { region: SupportedRegion; today?: string } = { region: 'IE' },
): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  const fmt = (v: Minor) => formatMoney(v, r.currency);
  const today = opts.today ?? todayIso();

  if (r.total === null) {
    issues.push({ code: 'total_missing', severity: 'error', message: 'Enter the receipt total before saving.' });
  } else if (r.total < 0) {
    issues.push({ code: 'total_negative', severity: 'warning', message: 'The total is negative. Is this a refund?' });
  }
  if (!r.merchant?.trim()) {
    issues.push({ code: 'merchant_missing', severity: 'warning', message: 'Merchant not identified.' });
  }
  if (!r.date) {
    issues.push({ code: 'date_missing', severity: 'warning', message: 'Purchase date not identified.' });
  } else if (!isValidIsoDate(r.date)) {
    issues.push({ code: 'date_invalid', severity: 'error', message: 'The date is not valid. Use YYYY-MM-DD.' });
  } else if (r.date > addDays(today, 1)) {
    issues.push({ code: 'date_future', severity: 'warning', message: 'The date is in the future.' });
  }

  if (r.discount !== null && r.discount < 0) {
    issues.push({ code: 'discount_negative', severity: 'error', message: 'Enter the discount as a positive amount.' });
  }

  if (r.vat !== null) {
    if (r.vat < 0) issues.push({ code: 'vat_negative', severity: 'error', message: 'VAT cannot be negative.' });
    if (r.total !== null && r.total > 0 && r.vat > r.total) {
      issues.push({ code: 'vat_exceeds_total', severity: 'error', message: 'VAT is larger than the total.' });
    }
    if (r.vatStatus === 'not_identified') {
      issues.push({ code: 'vat_status_mismatch', severity: 'warning', message: 'A VAT amount is entered but marked as not identified.' });
    }
  } else if (r.vatStatus !== 'not_identified') {
    issues.push({ code: 'vat_missing', severity: 'error', message: 'VAT is marked as identified but no amount is entered.' });
  }
  if (r.vatStatus === 'not_identified') {
    issues.push({
      code: 'vat_unknown',
      severity: 'info',
      message: 'VAT not identified. This receipt is excluded from VAT totals (not counted as zero).',
    });
  }
  if (r.vatStatus === 'estimated') {
    issues.push({ code: 'vat_estimated', severity: 'info', message: 'VAT is an estimate based on a rate you chose.' });
  }

  // Subtotal / VAT / total reconciliation
  if (r.total !== null && r.subtotal !== null) {
    // The subtotal may be printed before or after discounts are taken off.
    const offsets = r.discount ? [0, r.discount] : [0];
    // Bottle deposits are often printed outside the subtotal ("Sub-total (excl. deposits)").
    const deposits = sum(r.items.filter((i) => /\bDEPOSIT\b/i.test(i.description ?? '')).map((i) => i.amount));
    // The printed "Deposit Paid" line is more reliable than OCR'd item names.
    const printed = /DEPOSIT\s+PA[I1L]D\D*?(\d+)[.,](\d{2})/i.exec(r.rawText ?? '');
    const paid = printed ? Number(printed[1]) * 100 + Number(printed[2]) : deposits;
    const depositMatches = paid > 0 && Math.abs(r.subtotal + paid - r.total) <= 1;
    const netMatches = r.vat !== null && offsets.some((d) => Math.abs(r.subtotal! - d + r.vat! - r.total!) <= 1);
    const grossMatches = offsets.some((d) => Math.abs(r.subtotal! - d - r.total!) <= 1);
    if (!netMatches && !grossMatches && !depositMatches) {
      issues.push({
        code: 'subtotal_mismatch',
        severity: 'warning',
        message:
          r.vat !== null
            ? `Subtotal ${fmt(r.subtotal)} + VAT ${fmt(r.vat)} does not equal the total ${fmt(r.total)}, and the subtotal does not match the total.`
            : `Subtotal ${fmt(r.subtotal)} does not match the total ${fmt(r.total)} (discounts or charges may be missing).`,
      });
    }
  }

  if (r.total !== null && r.items.length > 0) {
    const itemsSum = sum(r.items.map((i) => i.amount));
    const discount = r.discount ?? 0;
    const matchesTotal = Math.abs(itemsSum - r.total) <= 1 || Math.abs(itemsSum - discount - r.total) <= 1;
    const matchesSub = r.subtotal !== null && Math.abs(itemsSum - r.subtotal) <= 1;
    if (!matchesTotal && !matchesSub) {
      issues.push({
        code: 'items_mismatch',
        severity: 'warning',
        message: `Items add up to ${fmt(itemsSum)}, but the total is ${fmt(r.total)}. Some items or discounts may have been missed.`,
      });
    }
  }

  // VAT breakdown checks
  const known = KNOWN_VAT_RATES_BP[opts.region];
  for (const l of r.vatLines) {
    const label = l.rateBp !== null ? formatRate(l.rateBp) : l.code ?? 'VAT';
    if (l.net !== null && l.vat !== null && l.gross !== null && Math.abs(l.net + l.vat - l.gross) > 1) {
      issues.push({ code: 'vat_line_sum', severity: 'warning', message: `${label}: net + VAT does not equal gross.` });
    }
    if (l.rateBp !== null && l.net !== null && l.vat !== null && Math.abs(vatFromNet(l.net, l.rateBp) - l.vat) > tol(l.vat, 2)) {
      issues.push({
        code: 'vat_line_rate',
        severity: 'warning',
        message: `${label}: VAT ${fmt(l.vat)} does not match ${label} of ${fmt(l.net)}.`,
      });
    }
    if (l.rateBp !== null && known.length && !known.includes(l.rateBp)) {
      issues.push({ code: 'vat_rate_unusual', severity: 'info', message: `${label} is not a standard rate in the selected region.` });
    }
  }
  if (r.vat !== null && r.vatLines.length && r.vatLines.every((l) => l.vat !== null)) {
    const linesVat = sum(r.vatLines.map((l) => l.vat));
    if (Math.abs(linesVat - r.vat) > r.vatLines.length) {
      issues.push({
        code: 'vat_lines_mismatch',
        severity: 'warning',
        message: `The VAT breakdown adds up to ${fmt(linesVat)}, but total VAT is ${fmt(r.vat)}.`,
      });
    }
  }
  if (r.total !== null && r.vatLines.length && r.vatLines.every((l) => l.gross !== null)) {
    const gross = sum(r.vatLines.map((l) => l.gross));
    if (Math.abs(gross - r.total) > r.vatLines.length) {
      issues.push({
        code: 'vat_gross_mismatch',
        severity: 'warning',
        message: `The VAT breakdown covers ${fmt(gross)} of sales, but the total is ${fmt(r.total)}.`,
      });
    }
  }
  return issues;
}

export function hasBlockingIssues(issues: ValidationIssue[]): boolean {
  return issues.some((i) => i.severity === 'error');
}

export function issueCountBySeverity(issues: ValidationIssue[]) {
  return {
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warning').length,
  };
}
