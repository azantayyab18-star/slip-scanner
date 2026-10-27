import { toInputString } from './money';
import type { VatStatus } from './types';

export interface CsvReceipt {
  date: string | null;
  createdAt: string;
  merchant: string | null;
  currency: string;
  subtotal: number | null;
  discount: number | null;
  vat: number | null;
  total: number;
  vatStatus: VatStatus;
  note: string | null;
}

function cell(v: string): string {
  // Guard against spreadsheet formula injection and quote when needed.
  const safe = /^[=+\-@\t\r]/.test(v) && !/^-?\d+(\.\d+)?$/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function receiptsToCsv(rows: CsvReceipt[]): string {
  const header = ['date', 'merchant', 'currency', 'subtotal', 'discount', 'vat', 'total', 'vat_status', 'note'];
  const lines = rows.map((r) =>
    [
      r.date ?? r.createdAt.slice(0, 10),
      r.merchant ?? '',
      r.currency,
      toInputString(r.subtotal),
      toInputString(r.discount),
      // Unknown VAT is exported blank, never as 0.
      r.vatStatus === 'not_identified' ? '' : toInputString(r.vat),
      toInputString(r.total),
      r.vatStatus,
      r.note ?? '',
    ]
      .map(cell)
      .join(','),
  );
  return [header.join(','), ...lines].join('\r\n') + '\r\n';
}
