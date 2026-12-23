import { KNOWN_VAT_RATES_BP, type SupportedRegion } from '../config/app';
import { readPrintedDeposit } from './derive';
import { addDays, isValidIsoDate, todayIso } from './parser/dates';
import { readPaymentTotals } from './parser/parseReceipt';
import { formatMoney, formatRate, sum, vatFromNet, type Minor } from './money';
import type { ValidationIssue, VatLine, VatStatus } from './types';

export interface ValidatableReceipt {
  merchant: string | null;
  date: string | null;
  dateCandidates?: string[];
  currency: string;
  rawText?: string;
  subtotal: Minor | null;
  discount: Minor | null;
  voucher?: Minor | null;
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
  const distinctDates = [...new Set(r.dateCandidates ?? [])];
  if (distinctDates.length > 1) {
    issues.push({
      code: 'date_conflict',
      severity: 'warning',
      field: 'date',
      message: `This receipt shows more than one date (${distinctDates.join(', ')}). Please confirm which one is the purchase date.`,
    });
  }

  if (r.voucher != null && (r.voucher < 0 || (r.total !== null && r.voucher > r.total))) {
    issues.push({ code: 'voucher_range', severity: 'error', message: 'Voucher must be between zero and the purchase total.' });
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
  const hasLineVat = r.vatLines.some((l) => l.vat !== null);
  if (r.vatStatus === 'not_identified' && !hasLineVat) {
    issues.push({
      code: 'vat_unknown',
      severity: 'info',
      message: 'VAT not identified. This receipt is excluded from VAT totals (not counted as zero).',
    });
  }
  if (r.vat === null && hasLineVat) {
    // A missing aggregate must not invalidate a usable breakdown.
    issues.push({
      code: 'vat_summary_missing',
      severity: 'info',
      field: 'vat',
      message: 'The VAT breakdown contains amounts, but no total VAT is set. Total VAT can be calculated from the lines.',
    });
  }
  if (r.vatStatus === 'estimated') {
    issues.push({ code: 'vat_estimated', severity: 'info', message: 'VAT is an estimate based on a rate you chose.' });
  }

  // Subtotal / VAT / total reconciliation
  let depositPaid: Minor | null = null;
  if (r.total !== null && r.subtotal !== null) {
    // The subtotal may be printed before or after discounts are taken off.
    const offsets = r.discount ? [0, r.discount] : [0];
    // Bottle deposits are often printed outside the subtotal ("Sub-total (excl. deposits)").
    // Only the printed line is trusted; items are no longer read or stored.
    depositPaid = readPrintedDeposit(r.rawText);
    const depositMatches = depositPaid !== null && depositPaid > 0 && Math.abs(r.subtotal + depositPaid - r.total) <= 1;
    const netMatches = r.vat !== null && offsets.some((d) => Math.abs(r.subtotal! - d + r.vat! - r.total!) <= 1);
    const grossMatches = offsets.some((d) => Math.abs(r.subtotal! - d - r.total!) <= 1);
    if (!netMatches && !grossMatches && !depositMatches) {
      issues.push({
        code: 'subtotal_mismatch',
        severity: 'warning',
        field: 'subtotal',
        message:
          r.vat !== null
            ? `Subtotal ${fmt(r.subtotal)} + VAT ${fmt(r.vat)} does not equal the total ${fmt(r.total)}, and the subtotal does not match the total.`
            : `Subtotal ${fmt(r.subtotal)} does not match the total ${fmt(r.total)} (discounts or charges may be missing).`,
      });
    }
  }

  // Tendered payments are printed after the total: payments - change should equal the total.
  // Only check when payment lines were actually found.
  if (r.total !== null && r.rawText) {
    const payments = readPaymentTotals(r.rawText, r.total);
    if (payments.paid > 0) {
      const voucher = r.voucher === undefined ? payments.voucher : r.voucher;
      const netPaid = payments.paid - (payments.voucher ?? 0) + (voucher ?? 0) - (payments.change ?? 0);
      if (Math.abs(netPaid - r.total) > 1) {
        issues.push({
          code: 'payment_mismatch',
          severity: 'warning',
          field: 'total',
          message: `Payments and change add up to ${fmt(netPaid)}, but the total is ${fmt(r.total)}. Please check the total and payment lines.`,
        });
      }
    }
  }

  // VAT breakdown checks
  const known = KNOWN_VAT_RATES_BP[opts.region];
  const seenLines = new Set<string>();
  for (const l of r.vatLines) {
    const label = l.rateBp !== null ? formatRate(l.rateBp) : l.code ?? 'VAT';
    const key = `${l.rateBp ?? ''}|${l.net ?? ''}|${l.vat ?? ''}|${l.gross ?? ''}`;
    if (seenLines.has(key)) {
      issues.push({
        code: 'vat_duplicate',
        severity: 'warning',
        field: 'vat',
        message: `The ${label} VAT line appears more than once. Please remove the duplicate.`,
      });
    }
    seenLines.add(key);
    if (l.vat === null) {
      issues.push({
        code: 'vat_line_incomplete',
        severity: 'warning',
        field: 'vat',
        message: 'A VAT line has no VAT amount, and it could not be calculated from the other amounts. Please check the breakdown.',
      });
    }
    if (l.net !== null && l.vat !== null && l.gross !== null && Math.abs(l.net + l.vat - l.gross) > 1) {
      issues.push({ code: 'vat_line_sum', severity: 'warning', field: 'vat', message: `${label}: net + VAT does not equal gross.` });
    }
    if (l.rateBp !== null && l.net !== null && l.vat !== null && Math.abs(vatFromNet(l.net, l.rateBp) - l.vat) > tol(l.vat, 2)) {
      issues.push({
        code: 'vat_line_rate',
        severity: 'warning',
        field: 'vat',
        message: `${label}: VAT ${fmt(l.vat)} does not match ${label} of ${fmt(l.net)}.`,
      });
    }
    if (l.rateBp === null && l.net !== null && l.vat !== null && l.vat > 0) {
      issues.push({
        code: 'vat_rate_unidentified',
        severity: 'warning',
        field: 'vat',
        message: 'A VAT line has net and VAT amounts, but its rate could not be matched to a supported rate. Please check it.',
      });
    }
    if (l.rateBp !== null && known.length && !known.includes(l.rateBp)) {
      issues.push({ code: 'vat_rate_unusual', severity: 'info', field: 'vat', message: `${label} is not a standard rate in the selected region.` });
    }
  }
  if (r.vat !== null && r.vatLines.length && r.vatLines.every((l) => l.vat !== null)) {
    const linesVat = sum(r.vatLines.map((l) => l.vat));
    if (Math.abs(linesVat - r.vat) > r.vatLines.length) {
      issues.push({
        code: 'vat_lines_mismatch',
        severity: 'warning',
        field: 'vat',
        message: `The VAT breakdown adds up to ${fmt(linesVat)}, but total VAT is ${fmt(r.vat)}.`,
      });
    }
  }
  if (r.total !== null && r.vatLines.length && r.vatLines.every((l) => l.gross !== null)) {
    const gross = sum(r.vatLines.map((l) => l.gross));
    const tol = r.vatLines.length;
    // Discounts are usually applied after the VAT table, and deposits may sit outside it.
    const candidates = [
      r.total,
      r.subtotal,
      r.discount !== null ? r.total + r.discount : null,
      depositPaid !== null ? r.total - depositPaid : null,
    ].filter((v): v is Minor => v !== null);
    if (!candidates.some((v) => Math.abs(gross - v) <= tol)) {
      issues.push({
        code: 'vat_gross_mismatch',
        severity: 'warning',
        field: 'vat',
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
