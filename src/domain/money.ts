/**
 * Money is always handled as integer minor units (cents). Never use floats for
 * sums. Rates are integer basis points (2300 = 23.00%, 1350 = 13.5%).
 */
export type Minor = number;

/** Round half away from zero for a/b with integers, avoiding float drift. */
export function divRound(numerator: number, denominator: number): number {
  if (denominator === 0) throw new Error('Division by zero');
  const sign = Math.sign(numerator) * Math.sign(denominator) || 1;
  const n = Math.abs(numerator);
  const d = Math.abs(denominator);
  return sign * Math.floor((2 * n + d) / (2 * d));
}

/** VAT contained in a VAT-inclusive (gross) amount. */
export function vatFromGross(gross: Minor, rateBp: number): Minor {
  return divRound(gross * rateBp, 10000 + rateBp);
}

/** VAT on top of a VAT-exclusive (net) amount. */
export function vatFromNet(net: Minor, rateBp: number): Minor {
  return divRound(net * rateBp, 10000);
}

export function sum(values: (Minor | null | undefined)[]): Minor {
  let total = 0;
  for (const v of values) if (typeof v === 'number') total += v;
  return total;
}

/**
 * Parse a printed amount like "12.50", "1,234.56", "12,50", "-3.00", "3.00-", "€4.99".
 * Returns null when the string is not an unambiguous money value.
 */
export function parseAmount(input: string): Minor | null {
  let s = input.trim().replace(/[€£$]|EUR|GBP|USD/gi, '').replace(/\s+/g, '');
  if (!s) return null;
  let negative = false;
  if (/^-/.test(s) || /-$/.test(s) || /^\(.*\)$/.test(s) || /CR$/i.test(s)) negative = true;
  s = s.replace(/^[-(]+|[-)]+$|CR$/gi, '');
  // Decimal separator is the last '.' or ',' followed by exactly two digits.
  const m = s.match(/^(\d{1,3}(?:[.,\s]\d{3})*|\d+)[.,](\d{2})$/);
  if (!m) return null;
  const whole = m[1].replace(/[.,\s]/g, '');
  const value = Number(whole) * 100 + Number(m[2]);
  if (!Number.isSafeInteger(value)) return null;
  return negative ? -value : value;
}

/** Parse user-typed input in forms; tolerant of a missing decimal part ("12" -> 1200). */
export function parseUserAmount(input: string): Minor | null {
  const t = input.trim();
  if (!t) return null;
  const strict = parseAmount(t);
  if (strict !== null) return strict;
  const m = t.replace(/[€£$\s]/g, '').match(/^(-)?(\d+)(?:[.,](\d))?$/);
  if (!m) return null;
  const value = Number(m[2]) * 100 + (m[3] ? Number(m[3]) * 10 : 0);
  return m[1] ? -value : value;
}

export function toInputString(value: Minor | null | undefined): string {
  if (value === null || value === undefined) return '';
  const sign = value < 0 ? '-' : '';
  const abs = Math.abs(value);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

const formatters = new Map<string, Intl.NumberFormat>();

export function formatMoney(value: Minor, currency = 'EUR', locale = 'en-IE'): string {
  const key = `${locale}|${currency}`;
  let f = formatters.get(key);
  if (!f) {
    try {
      f = new Intl.NumberFormat(locale, { style: 'currency', currency, minimumFractionDigits: 2 });
    } catch {
      f = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR' });
    }
    formatters.set(key, f);
  }
  // Format from the integer to avoid float artefacts in display.
  return f.format(value / 100);
}

/** Parse "23%", "13.5 %", "13,5%", "9.00%" to basis points. */
export function parseRateBp(input: string): number | null {
  const m = input.replace(',', '.').match(/(\d{1,2}(?:\.\d{1,2})?)\s*%/);
  if (!m) return null;
  const bp = Math.round(Number(m[1]) * 100);
  return bp >= 0 && bp <= 3000 ? bp : null;
}

export function formatRate(bp: number): string {
  const v = bp / 100;
  return `${Number.isInteger(v) ? v.toFixed(0) : String(v)}%`;
}
