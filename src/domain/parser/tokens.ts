import { parseAmount, parseRateBp, type Minor } from '../money';

/** Fix common OCR confusions inside numeric tokens only ("1O.5O" -> "10.50"). */
export function fixNumericToken(token: string): string {
  if (/^[-€£$]?[\dOoIl]+[.,][\dOoIl]{2}[-A-Z*]?$/.test(token) && /\d/.test(token)) {
    return token.replace(/[Oo]/g, '0').replace(/[Il](?=[\d.,])|(?<=[\d.,])[Il]/g, '1');
  }
  return token;
}

export function normalizeRow(row: string): string {
  return row
    .replace(/[‒-―−]/g, '-')
    .replace(/\t/g, ' ')
    .split(/\s+/)
    .map(fixNumericToken)
    .join(' ')
    // A euro sign read as "F" and zeros read as "O": "FO.0O" -> "0.00"
    .replace(/(?<= )F(?=[\dO]+\.[\dO]{2}(?![\w.]))/g, '')
    .replace(/(?<= )[\dO]+\.[\dO]{2}(?![\w.])/g, (m) => m.replace(/O/g, '0'))
    // A lost decimal point before a VAT letter: "CRISPS 1 95 D" -> "1.95 D"
    .replace(/(?<=[A-Za-z] )(\d{1,2}) (\d{2})(?= [A-G]$)/, '$1.$2')
    // "12 . 50" or "12 ,50" -> "12.50"
    .replace(/(\d)\s+([.,])\s*(\d{2})(?!\d)/g, '$1$2$3')
    // "€ 12.50" -> "€12.50"
    .replace(/([€£$])\s+(?=\d)/g, '$1')
    .trim();
}

export interface AmountToken {
  value: Minor;
  index: number;
  length: number;
  raw: string;
}

/**
 * Money-looking tokens in a row. Excludes percentages ("23.00%"), dates
 * ("12.03.2026") and times.
 */
const AMOUNT_RE =
  /(?<![\d.,:\/])(\(?-?\s?[€£$]?\s?(?:\d{1,3}(?:,\d{3})+|\d+)[.,]\d{2}\)?-?)(?![\d%]|\s*%|[.,:\/]\d)/g;

export function findAmounts(row: string): AmountToken[] {
  const out: AmountToken[] = [];
  for (const m of row.matchAll(AMOUNT_RE)) {
    const lead = m[1].length - m[1].trimStart().length; // the match may begin on a space
    const raw = m[1].trim();
    const value = parseAmount(raw);
    if (value === null) continue;
    out.push({ value, index: (m.index ?? 0) + lead, length: m[0].length - lead, raw });
  }
  return out;
}

export interface RateToken {
  bp: number;
  index: number;
  length: number;
}

export function findRates(row: string): RateToken[] {
  const out: RateToken[] = [];
  for (const m of row.matchAll(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/g)) {
    const bp = parseRateBp(m[0]);
    if (bp === null) continue;
    out.push({ bp, index: m.index ?? 0, length: m[0].length });
  }
  return out;
}

export function letterCount(s: string): number {
  return (s.match(/[A-Za-zÀ-ÿ]/g) ?? []).length;
}

/** Remove the matched spans (e.g. rates) so amounts aren't confused with them. */
export function stripSpans(row: string, spans: { index: number; length: number }[]): string {
  let out = row;
  for (const s of [...spans].sort((a, b) => b.index - a.index)) {
    out = out.slice(0, s.index) + ' '.repeat(s.length) + out.slice(s.index + s.length);
  }
  return out;
}
