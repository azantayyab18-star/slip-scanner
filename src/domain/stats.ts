import type { Minor } from './money';
import type { VatStatus } from './types';
import { todayIso } from './parser/dates';

export type PeriodKey = 'this_month' | 'last_month' | 'last_3_months' | 'this_year' | 'all';

export const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: 'this_month', label: 'This month' },
  { key: 'last_month', label: 'Last month' },
  { key: 'last_3_months', label: '3 months' },
  { key: 'this_year', label: 'This year' },
  { key: 'all', label: 'All time' },
];

export interface DateRange {
  from: string | null;
  to: string | null;
}

function ym(y: number, m: number) {
  const d = new Date(Date.UTC(y, m, 1));
  return { y: d.getUTCFullYear(), m: d.getUTCMonth() };
}
function iso(y: number, m: number, d: number) {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
function lastDay(y: number, m: number) {
  return new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
}

export function periodRange(key: PeriodKey, today = todayIso()): DateRange {
  const [y, mo] = today.split('-').map(Number);
  const m = mo - 1;
  switch (key) {
    case 'this_month':
      return { from: iso(y, m, 1), to: iso(y, m, lastDay(y, m)) };
    case 'last_month': {
      const p = ym(y, m - 1);
      return { from: iso(p.y, p.m, 1), to: iso(p.y, p.m, lastDay(p.y, p.m)) };
    }
    case 'last_3_months': {
      const p = ym(y, m - 2);
      return { from: iso(p.y, p.m, 1), to: iso(y, m, lastDay(y, m)) };
    }
    case 'this_year':
      return { from: `${y}-01-01`, to: `${y}-12-31` };
    case 'all':
      return { from: null, to: null };
  }
}

export interface StatReceipt {
  merchant: string | null;
  date: string | null;
  createdAt: string;
  currency: string;
  total: Minor;
  vat: Minor | null;
  vatStatus: VatStatus;
}

/** Receipts without a printed date fall back to the day they were saved. */
export function effectiveDate(r: Pick<StatReceipt, 'date' | 'createdAt'>): string {
  return r.date ?? r.createdAt.slice(0, 10);
}

export function inRange(r: Pick<StatReceipt, 'date' | 'createdAt'>, range: DateRange): boolean {
  const d = effectiveDate(r);
  return (!range.from || d >= range.from) && (!range.to || d <= range.to);
}

export interface Summary {
  count: number;
  spending: Minor;
  /** VAT summed only over receipts whose VAT is known. */
  vatIdentified: Minor;
  receiptsWithVat: number;
  receiptsWithoutVat: number;
  /** Spending on receipts with unknown VAT (VAT not counted as zero). */
  spendingWithoutVat: Minor;
  estimatedVat: Minor;
}

export function summarize(receipts: StatReceipt[]): Summary {
  const s: Summary = {
    count: 0, spending: 0, vatIdentified: 0, receiptsWithVat: 0,
    receiptsWithoutVat: 0, spendingWithoutVat: 0, estimatedVat: 0,
  };
  for (const r of receipts) {
    s.count++;
    s.spending += r.total;
    if (r.vat !== null && r.vatStatus !== 'not_identified') {
      s.vatIdentified += r.vat;
      s.receiptsWithVat++;
      if (r.vatStatus === 'estimated') s.estimatedVat += r.vat;
    } else {
      s.receiptsWithoutVat++;
      s.spendingWithoutVat += r.total;
    }
  }
  return s;
}

export interface MonthBucket {
  key: string; // YYYY-MM
  label: string;
  spending: Minor;
  vat: Minor;
  count: number;
}

export function monthlyTrend(receipts: StatReceipt[], months: number, today = todayIso()): MonthBucket[] {
  const [y, mo] = today.split('-').map(Number);
  const buckets: MonthBucket[] = [];
  for (let i = months - 1; i >= 0; i--) {
    const p = ym(y, mo - 1 - i);
    const key = `${p.y}-${String(p.m + 1).padStart(2, '0')}`;
    const label = new Date(Date.UTC(p.y, p.m, 1)).toLocaleDateString('en-IE', { month: 'short', timeZone: 'UTC' });
    buckets.push({ key, label, spending: 0, vat: 0, count: 0 });
  }
  const index = new Map(buckets.map((b) => [b.key, b]));
  for (const r of receipts) {
    const b = index.get(effectiveDate(r).slice(0, 7));
    if (!b) continue;
    b.spending += r.total;
    b.count++;
    if (r.vat !== null && r.vatStatus !== 'not_identified') b.vat += r.vat;
  }
  return buckets;
}

export interface MerchantRow {
  merchant: string;
  spending: Minor;
  count: number;
}

export function merchantBreakdown(receipts: StatReceipt[], limit = 6): MerchantRow[] {
  const map = new Map<string, MerchantRow>();
  for (const r of receipts) {
    const name = r.merchant?.trim() || 'Unknown merchant';
    const k = name.toLowerCase();
    const row = map.get(k) ?? { merchant: name, spending: 0, count: 0 };
    row.spending += r.total;
    row.count++;
    map.set(k, row);
  }
  return [...map.values()].sort((a, b) => b.spending - a.spending).slice(0, limit);
}

/** Currencies present in a set. Totals across different currencies must not be summed. */
export function currenciesOf(receipts: StatReceipt[]): string[] {
  return [...new Set(receipts.map((r) => r.currency))];
}

