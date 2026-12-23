import { KNOWN_VAT_RATES_BP, type SupportedRegion } from '../../config/app';
import { completeVatLine, deriveDraftValues } from '../derive';
import { parseRateBp, sum, vatFromGross, vatFromNet, type Minor } from '../money';
import type { FieldConfidence, FieldSources, ReceiptDraft, VatLine, VatStatus, VatTreatment } from '../types';
import { addDays, findDatesInRow, todayIso } from './dates';
import { findAmounts, findRates, letterCount, normalizeRow, stripSpans, type AmountToken } from './tokens';

export interface ParseOptions {
  defaultCurrency: string;
  region: SupportedRegion;
  /** ISO date used to reject future dates; defaults to today. */
  today?: string;
}

const KNOWN_MERCHANTS = [
  'DAY TODAY',
  'TESCO', 'DUNNES STORES', 'SUPERVALU', 'LIDL', 'ALDI', 'CENTRA', 'EUROSPAR', 'SPAR', 'MACE', 'LONDIS',
  'CIRCLE K', 'APPLEGREEN', 'PENNEYS', 'PRIMARK', 'BOOTS', 'WOODIES', 'HARVEY NORMAN', 'IKEA', 'MARKS & SPENCER',
  'M&S', 'EASONS', 'DEALZ', 'HOLLAND & BARRETT', 'TK MAXX', 'HOMESTORE', 'EURO GIANT', 'MAXOL', 'TOPAZ',
];

const RE = {
  subtotal: /\bSUB\s*-?\s*TOTAL\b|\bNET\s+TOTAL\b|\bTOTAL\s+(?:NET|EXCL\.?(?:UDING)?\s+(?:VAT|TAX)|EX\.?\s*(?:VAT|TAX))\b/,
  totalInclVat: /\bTOTAL\b.*\b(?:INCL?\.?|INCLUDING|INC\.?)\s+(?:VAT|TAX)\b/,
  totalStrong:
    /\b(?:TOTAL\s+(?:TO\s+PAY|DUE|PAYABLE|AMOUNT)|AMOUNT\s+(?:DUE|PAYABLE)|BALANCE\s+(?:DUE|TO\s+PAY)|GRAND\s+TOTAL|TO\s+PAY)\b/,
  totalWeak: /\bTOTAL\b/,
  notTotal:
    /\bTOTAL\s+(?:VAT|TAX|SAVINGS?|SAVED|DISCOUNTS?|ITEMS?|QTY|QUANTITY|POINTS|UNITS)\b|\b(?:VAT|TAX|ITEMS?|POINTS)\s+TOTAL\b|\bSAVINGS\b|\bYOU\s+SAVED\b|\bPOINTS\b/,
  vatWord: /\b(?:VAT|V\.A\.T\.?|TAX|BTW|MWST|TVA|IVA)\b/,
  vatRegNo: /\b(?:VAT|TAX)\s*(?:REG(?:ISTRATION)?\.?\s*)?(?:NO|NUMBER|NUM|#|ID)\b|\bIE\s?\d{7}[A-Z]{1,2}\b/,
  exempt: /\bEXEMPT\b/,
  payment: /\b(?:VISA|MASTERCARD|MASTER\s?CARD|DEBIT|CREDIT|CARD|CONTACTLESS|AMEX|MAESTRO|APPLE\s?PAY|GOOGLE\s?PAY|CASH|TENDER(?:ED)?|PAID)\b/,
  change: /\bCHANGE\b/,
  nonItem:
    /\b(?:TOTAL|SUB\s*-?\s*TOTAL|VAT|TAX|CHANGE|CASH|CARD|VISA|MASTERCARD|DEBIT|CREDIT|BALANCE|TENDER(?:ED)?|PAID|DEPOSIT|AUTH|TERMINAL|MERCHANT|APPROVED|RECEIPT\s+NO|INVOICE|TEL|PHONE|SAVINGS?|POINTS|CLUBCARD|REFUND\s+POLICY|THANK|GOODS\s*:)\b/,
  /** Always a discount when it carries an amount. */
  discountStrong: /\b(?:DISCOUNTS?|SAVINGS?|SAVED|MONEY\s+OFF|MULTI\s?-?BUY|PROMO(?:TION)?|PRICE\s+CUT)\b/,
  /** A discount only when the amount is negative (otherwise e.g. a "Reduced" item or a gift-voucher payment). */
  discountWeak: /\b(?:OFFER|COUPON|VOUCHER|REDUCED|REDUCTION|LOYALTY|CLUBCARD\s+PRICE|LIDL\s+PLUS|MEMBER\s+PRICE|DEAL)\b/,
  discountTotal: /\b(?:TOTAL\s+(?:SAVINGS?|DISCOUNTS?|SAVED)|YOU\s+(?:HAVE\s+)?SAVED|SAVINGS?\s+(?:TODAY|TOTAL)|DISCOUNTS?\s+TOTAL)\b/,
  headerRow: /\b(?:DESCRIPTION|QTY|PRICE|AMOUNT|ITEM)\b.*\b(?:PRICE|AMOUNT|TOTAL|EUR|€)\b/,
  qty: /(?:^|\s)(\d{1,3})\s*[xX@]\s*[€£$]?(\d+[.,]\d{2})/,
};

function confidenceFromScore(n: number): FieldConfidence {
  return n >= 3 ? 'high' : n === 2 ? 'medium' : n === 1 ? 'low' : 'none';
}

function vatValueSource(status: VatStatus, value: Minor | null): FieldSources['vat'] {
  if (value === null) return 'unidentified';
  if (status === 'printed') return 'printed';
  if (status === 'estimated') return 'estimated';
  return 'calculated';
}

interface Row {
  text: string;
  up: string;
  amounts: AmountToken[];
}

function makeRow(text: string): Row {
  // Rates are stripped before looking for amounts so "13,50%" is never a price.
  return { text, up: text.toUpperCase(), amounts: findAmounts(stripSpans(text, findRates(text))) };
}

/** Letters outside amounts, ignoring a trailing one-letter VAT code and currency words. */
function wordLetters(row: Row): number {
  let rest = row.text;
  for (const a of [...row.amounts].sort((x, y) => y.index - x.index)) rest = rest.slice(0, a.index) + ' ' + rest.slice(a.index + a.length);
  return letterCount(rest.replace(/\b(?:EUR|GBP|USD)\b/gi, '').replace(/(?:^|\s)[A-Z*](?=\s|$)/gi, ' '));
}

/**
 * A row with a percentage that is a VAT line ("A 0.0% VAT 8.59 0.00", "0%  12.99",
 * "VAT @ 13.5%  0.80"), as opposed to a product name like "Light Milk 1%  2.10".
 */
function isVatRateRow(r: Row): boolean {
  if (!findRates(r.text).length) return false;
  return RE.vatWord.test(r.up) || r.amounts.length >= 2 || /^\s*(?:[A-Z]\s*[=:-]?\s*)?\d{1,2}(?:[.,]\d{1,2})?\s*%/.test(r.up);
}

type Kind = 'label' | 'amount' | 'other';
function kindOf(row: Row): Kind {
  // Table headings ("%  Net  Tax  Gross", "Description  Qty  Price") are never one half of a split row.
  // (A row with an actual rate like "A 0.0% VAT" is data, not a heading.)
  if (!findRates(row.text).length && (headerRoles(row.up) || RE.headerRow.test(row.up))) return 'other';
  if (!row.amounts.length) return letterCount(row.text) >= 2 && !findDatesInRow(row.text).length ? 'label' : 'other';
  // Three or more amounts is a table row, not a lone price.
  if (row.amounts.length >= 3) return 'other';
  // A rate row ("0%  12.99") is a complete VAT line, not a lone price.
  return wordLetters(row) === 0 && !findRates(row.text).length ? 'amount' : 'other';
}

/**
 * When OCR returns a receipt's description and price columns as separate rows
 * (tilted photo, curled paper), rejoin them: inside each uninterrupted run of
 * label-only and amount-only rows, pair the i-th label with the i-th amount.
 * Excess leading labels (shop headers) are left alone; any other mismatch is
 * left untouched rather than guessed.
 */
function pairColumns(rows: Row[]): Row[] {
  const out: Row[] = [];
  let i = 0;
  while (i < rows.length) {
    if (kindOf(rows[i]) === 'other') {
      out.push(rows[i++]);
      continue;
    }
    let j = i;
    while (j < rows.length && kindOf(rows[j]) !== 'other') j++;
    const seg = rows.slice(i, j);
    const labels = seg.filter((r) => kindOf(r) === 'label');
    const amounts = seg.filter((r) => kindOf(r) === 'amount');
    const excess = labels.length - amounts.length;
    const interleaved = amounts.length > 0 && labels.length > 0;
    if (interleaved && excess >= 0) {
      const kept = labels.slice(0, excess);
      out.push(...kept);
      labels.slice(excess).forEach((l, k) => out.push(makeRow(`${l.text}   ${amounts[k].text}`)));
    } else {
      out.push(...seg);
    }
    i = j;
  }
  return out;
}

/** "2 x 0.35", "3 @ 1.20": the quantity detail under an item, not an item of its own. */
const QTY_ROW = /^\s*\d{1,3}\s*[xX@]\s*[€£$]?\s*\d+[.,]\d{2}\s*$/;

function isTotalsRow(r: Row): boolean {
  return RE.subtotal.test(r.up) || RE.totalInclVat.test(r.up) || RE.totalStrong.test(r.up) || (RE.totalWeak.test(r.up) && !RE.notTotal.test(r.up));
}

/**
 * Crumpled or curved receipts can shift the price column by a row in places
 * ("1.49 A" / "6 Eggs Omega 3" / "0.99 A" / "Penne 1.59 A" / "American Style Smoke").
 * Between the first price and the TOTAL line, item names and prices still appear
 * in the same order, so when the item area contains lone names or lone prices
 * and the counts match, rebuild it by pairing the i-th name with the i-th price.
 * Quantity detail lines stay under their item. Any count mismatch: left untouched.
 */
function realignItems(rows: Row[]): Row[] {
  const start = rows.findIndex((r) => r.amounts.length > 0 && !QTY_ROW.test(r.text));
  if (start < 0) return rows;
  const end = rows.findIndex((r, i) => i >= start && isTotalsRow(r));
  if (end < 0) return rows;

  const names: string[] = [];
  const prices: string[] = [];
  const qty: { after: number; row: Row }[] = [];
  let misaligned = false;
  for (const r of rows.slice(start, end)) {
    if (QTY_ROW.test(r.text)) {
      qty.push({ after: prices.length, row: r });
      continue;
    }
    if (!r.amounts.length) {
      if (letterCount(r.text) >= 2) {
        names.push(r.text);
        misaligned = true;
      }
      continue;
    }
    const at = r.amounts[0].index;
    const name = r.text.slice(0, at).trim();
    if (letterCount(name) >= 2) names.push(name);
    else misaligned = true;
    prices.push(r.text.slice(at).trim());
  }
  if (!misaligned) return rows;

  let from = start;
  // The first name may sit just above the first price.
  if (names.length === prices.length - 1 && from > 0 && kindOf(rows[from - 1]) === 'label') {
    names.unshift(rows[from - 1].text);
    from--;
  }
  if (names.length !== prices.length) return rows;

  const rebuilt: Row[] = qty.filter((q) => q.after === 0).map((q) => q.row);
  prices.forEach((price, i) => {
    rebuilt.push(makeRow(`${names[i]}   ${price}`));
    for (const q of qty) if (q.after === i + 1) rebuilt.push(q.row);
  });
  return [...rows.slice(0, from), ...rebuilt, ...rows.slice(end)];
}

function toRows(input: string | string[]): Row[] {
  const lines = Array.isArray(input) ? input : input.split(/\r?\n/);
  return realignItems(
    pairColumns(
      lines
        .map(normalizeRow)
        .filter((t) => t.length > 0)
        .map(makeRow),
    ),
  );
}

function lastAmount(row: Row): Minor | null {
  return row.amounts.length ? row.amounts[row.amounts.length - 1].value : null;
}

interface PaymentTotals {
  paid: Minor;
  voucher: Minor | null;
  change: Minor | null;
}

const voucherTender = /\b(?:R\s*R\s*D[I1]SC[O0]UNT|PAID\s*BY\s*:?\s*(?:GIFT\s+)?VOUCHER|VOUCHER\s+(?:PAYMENT|REDEEMED))\b/;

export function readPaymentTotals(input: string | string[], total?: Minor | null): PaymentTotals {
  return detectPaymentTotals(toRows(input), total);
}

function detectPaymentTotals(rows: Row[], total?: Minor | null): PaymentTotals {
  let paid = 0;
  let voucher = 0;
  const hasReturnSlip = rows.some(r => /\bRE[- ]?TURN\b/.test(r.up)) &&
    rows.some(r => /\bPET\b|\bVOUCHER\b/.test(r.up));
  let change: Minor | null = null;
  for (const row of rows) {
    // Side-by-side slips can put a PET refund on the same visual row as EFT
    // or NO CHANGE. Only read the amount on the payment side of that label.
    const r = /\b\d+\s*[X×]\s*PET\b/.test(row.up)
      ? makeRow(row.text.replace(/\b\d+\s*[x×]\s*PET\b\s*[€£$]?\s*\d+[.,]\d{2}/i, ''))
      : row;
    if (/\bNO\s+CHANGE\b/.test(r.up)) continue;
    const v = lastAmount(r);
    if (v === null) continue;
    if (RE.change.test(r.up)) {
      if (change === null) change = v;
      continue;
    }
    if (voucherTender.test(r.up) || (hasReturnSlip && /\bPAID BY\b.*\bDISCOUNT\b/.test(r.up))) {
      voucher += Math.abs(v);
      continue;
    }
    if ((!RE.payment.test(r.up) && !/\bEFT\b/.test(r.up)) || RE.vatWord.test(r.up)) continue;
    if (RE.nonItem.test(r.up.replace(RE.payment, ''))) continue;
    if (v > 0) paid += v;
  }

  // When OCR splits the tender label and price, require voucher evidence
  // and a printed amount matching the exact gap. Never infer from a gap alone.
  if (!voucher && total && paid > 0) {
    const gap = total - paid + (change ?? 0);
    const marked = hasReturnSlip || rows.some(r => voucherTender.test(r.up) || /^((GIFT )?VOUCHER)\b/.test(r.up));
    if (gap > 0 && marked && rows.some(r =>
      /\b(?:VOUCHER|TOTAL|DISCOUNT|PAID BY)\b/.test(r.up) && r.amounts.some(a => a.value === gap)
    )) voucher = gap;
  }
  return { paid: paid + voucher, voucher: voucher || null, change };
}

// ---------------------------------------------------------------- merchant

function detectMerchant(rows: Row[]): { value: string | null; confidence: FieldConfidence; conflicting: string[] } {
  const top = rows.slice(0, 10);
  const knownMatches: { name: string; index: number }[] = [];
  for (const name of KNOWN_MERCHANTS) {
    const re = new RegExp(`\\b${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')}\\b`);
    const index = top.findIndex((r) => re.test(r.up.replace(/,/g, '')));
    if (index >= 0) knownMatches.push({ name: titleCase(name), index });
  }
  if (knownMatches.length) {
    // Prefer the brand that appears first in the header; another known brand is a conflict.
    knownMatches.sort((a, b) => a.index - b.index);
    return { value: knownMatches[0].name, confidence: 'high', conflicting: knownMatches.slice(1).map((m) => m.name) };
  }
  const ADDRESS = /\b(?:ROAD|RD|STREET|ST|AVENUE|AVE|LANE|SQUARE|PLACE|PARK|QUAY|DRIVE|CO\.?|COUNTY|DUBLIN|CORK|GALWAY|LIMERICK|EIRCODE)\b/;
  const EIRCODE = /\b[AC-FHKNPRTV-Y]\d{2}\s?[0-9AC-FHKNPRTV-Y]{4}\b|\bD\d{1,2}\b/;
  const NOT_NAME = /\b(?:RECEIPT|INVOICE|WELCOME|TEL|PHONE|WWW|HTTPS?|VAT|TAX|DATE|TIME|CASHIER|SERVER|TABLE|TRANSACTION|ORDER|TILL|STORE\s+NO)\b|@|\.(?:IE|COM)\b/;
  for (const [i, r] of rows.slice(0, 6).entries()) {
    const letters = letterCount(r.text);
    const compact = r.text.replace(/\s/g, '');
    if (letters < 3 || letters / compact.length < 0.6) continue;
    if (NOT_NAME.test(r.up) || findDatesInRow(r.text).length || r.amounts.length) continue;
    // Addresses carry numbers, commas or postcodes. A street word alone is only an address
    // after the first line ("McMahons of Botanic Avenue" is a name; "Thomas Street" below a logo is not).
    if (/\d/.test(r.text) || r.text.includes(',') || EIRCODE.test(r.up)) continue;
    if (i > 0 && ADDRESS.test(r.up)) continue;
    return { value: titleCase(r.text.slice(0, 60)), confidence: i === 0 ? 'medium' : 'low', conflicting: [] };
  }
  return { value: null, confidence: 'none', conflicting: [] };
}

function titleCase(s: string): string {
  if (s !== s.toUpperCase()) return s.trim();
  return s
    .toLowerCase()
    .replace(/(^|[\s&\-/(])([a-zà-ÿ])/g, (_, p, c: string) => p + c.toUpperCase())
    .replace(/\bM&s\b/i, 'M&S')
    .trim();
}

// ---------------------------------------------------------------- date

interface DateDetection {
  value: string | null;
  confidence: FieldConfidence;
  candidates: string[];
  conflicting: boolean;
}

/**
 * Dates on a receipt have different meanings: the sale date, the card terminal
 * date, a print date, or a settlement date. Prefer an explicitly labelled sale
 * date; otherwise use the first plain date. Never merge dates from different rows.
 */
function detectDate(rows: Row[], today: string): DateDetection {
  const limit = addDays(today, 1);
  type Candidate = { iso: string; primary: boolean; secondary: boolean; index: number };
  const candidates: Candidate[] = [];
  for (const [index, r] of rows.entries()) {
    const secondary = /\b(?:PRINT(?:ED)?|SETTLE|TERMINAL|CARD|AUTH|EXPIRY|VALID)\b/.test(r.up);
    const primary = /\b(?:DATE|PURCHASE|TRANSACTION)\b/.test(r.up) && !secondary;
    for (const iso of findDatesInRow(r.text)) {
      if (iso > limit || iso < '2000-01-01') continue;
      candidates.push({ iso, primary, secondary, index });
    }
  }
  if (!candidates.length) return { value: null, confidence: 'none', candidates: [], conflicting: false };

  const primary = candidates.find((c) => c.primary);
  const plain = candidates.find((c) => !c.secondary);
  const chosen = primary ?? plain ?? candidates[0];
  const distinct = [...new Set(candidates.map((c) => c.iso))];
  return {
    value: chosen.iso,
    confidence: primary || distinct.length === 1 ? 'high' : chosen.secondary ? 'low' : 'medium',
    candidates: distinct,
    conflicting: distinct.length > 1,
  };
}

// ---------------------------------------------------------------- currency

function detectCurrency(text: string, fallback: string): { currency: string; detected: boolean; conflicting: string[] } {
  const counts = {
    EUR: (text.match(/€|\bEUR\b/gi) ?? []).length,
    GBP: (text.match(/£|\bGBP\b/gi) ?? []).length,
    USD: (text.match(/\$|\bUSD\b/gi) ?? []).length,
  };
  const found = (Object.entries(counts) as [string, number][]).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]);
  if (found.length) return { currency: found[0][0], detected: true, conflicting: found.slice(1).map(([code]) => code) };
  return { currency: fallback, detected: false, conflicting: [] };
}

// ---------------------------------------------------------------- totals

interface TotalsResult {
  total: Minor | null;
  totalScore: number;
  subtotal: Minor | null;
  /** Index of the first totals-type row; items are only read above it. */
  firstTotalsRow: number;
  notes: string[];
}

function detectTotals(rows: Row[]): TotalsResult {
  const notes: string[] = [];
  let strong: { v: Minor; i: number } | null = null;
  let weak: { v: Minor; i: number } | null = null;
  let subtotal: Minor | null = null;
  let firstTotalsRow = rows.length;

  rows.forEach((r, i) => {
    const v = lastAmount(r);
    const isSub = RE.subtotal.test(r.up);
    const isTotalInclVat = RE.totalInclVat.test(r.up);
    if (isSub && !isTotalInclVat) {
      if (v !== null && subtotal === null) subtotal = v;
      firstTotalsRow = Math.min(firstTotalsRow, i);
      return;
    }
    if (RE.notTotal.test(r.up) && !isTotalInclVat) return;
    if (isTotalInclVat || RE.totalStrong.test(r.up)) {
      firstTotalsRow = Math.min(firstTotalsRow, i);
      if (v !== null && !strong) strong = { v, i };
      else if (v !== null && strong && v !== strong.v) {
        notes.push(`Two different totals are printed (${(strong.v / 100).toFixed(2)} and ${(v / 100).toFixed(2)}). Please check the total.`);
      }
      return;
    }
    if (RE.totalWeak.test(r.up)) {
      firstTotalsRow = Math.min(firstTotalsRow, i);
      // The last plain TOTAL usually is the grand total (some receipts print a running total first).
      if (v !== null && (!weak || v >= weak.v)) weak = { v, i };
    }
  });

  const payments = rows
    .filter((r) => RE.payment.test(r.up) && !RE.change.test(r.up) && !RE.nonItem.test(r.up.replace(RE.payment, '')))
    .map(lastAmount)
    .filter((v): v is Minor => v !== null);
  const cardPayment = rows
    // A deposit is printed outside the purchase total; it is not a card payment.
    .filter((r) => RE.payment.test(r.up) && !/\bCASH\b|\bTENDER|\bDEPOSIT\b/.test(r.up) && !RE.change.test(r.up))
    .map(lastAmount)
    .filter((v): v is Minor => v !== null);

  const chosen = (strong ?? weak) as { v: Minor; i: number } | null;
  let total: Minor | null = chosen ? chosen.v : null;
  let score = 0;
  if (chosen) {
    score = strong ? 2 : 1;
    if (payments.includes(chosen.v) || cardPayment.includes(chosen.v)) score += 1;
    if (subtotal !== null && subtotal === chosen.v) score += 1;
  } else if (cardPayment.length) {
    total = cardPayment[cardPayment.length - 1];
    score = 1;
    notes.push('No "Total" line was found. The total was taken from the card payment amount.');
  }
  return { total, totalScore: score, subtotal, firstTotalsRow, notes };
}

// ---------------------------------------------------------------- VAT

type Role = 'net' | 'vat' | 'gross';

function headerRoles(up: string): Role[] | null {
  const found: { role: Role; idx: number }[] = [];
  const add = (role: Role, re: RegExp) => {
    const m = re.exec(up);
    if (m && !found.some((f) => f.role === role)) found.push({ role, idx: m.index });
  };
  add('net', /\b(?:NET|EXCL\.?|EX\.?\s*VAT|NETT)\b/);
  add('gross', /\b(?:GROSS|INCL\.?|INC\.?\s*VAT|TOTAL|SALES|AMOUNT)\b/);
  // "VAT" may also appear in "VAT RATE"/"VAT CODE"; take the last VAT/TAX occurrence as the VAT column.
  const vatIdx = Math.max(up.lastIndexOf('VAT'), up.lastIndexOf('TAX'));
  const rateLabel = /\b(?:VAT|TAX)\s+(?:RATE|CODE|%)/.exec(up);
  if (vatIdx >= 0 && !(rateLabel && rateLabel.index === vatIdx && found.length >= 2)) {
    found.push({ role: 'vat', idx: vatIdx });
  }
  // A single labelled column is enough when the row is clearly a rate table header ("RATE  GROSS").
  if (found.length < 2 && !(found.length === 1 && /\bRATE\b|%/.test(up))) return null;
  return found.sort((a, b) => a.idx - b.idx).map((f) => f.role);
}

function tolerance(v: Minor): Minor {
  return Math.max(2, Math.round(Math.abs(v) * 0.01));
}

function near(a: Minor, b: Minor, tol = 1): boolean {
  return Math.abs(a - b) <= tol;
}

function assignByHeuristic(rateBp: number, amounts: Minor[]): Pick<VatLine, 'net' | 'vat' | 'gross'> | null {
  if (amounts.length >= 3) {
    const [a, b, c] = amounts.slice(-3);
    const perms: [Minor, Minor, Minor][] = [
      [a, b, c], [b, a, c], [a, c, b], [c, a, b], [b, c, a], [c, b, a],
    ];
    for (const [net, vat, gross] of perms) {
      if (near(net + vat, gross) && near(vatFromNet(net, rateBp), vat, tolerance(vat))) return { net, vat, gross };
    }
    return null;
  }
  if (amounts.length === 2) {
    const [a, b] = amounts;
    for (const [x, y] of [[a, b], [b, a]] as [Minor, Minor][]) {
      if (rateBp === 0 && y === 0) return { net: x, vat: 0, gross: x };
      if (rateBp > 0 && near(vatFromNet(x, rateBp), y, tolerance(y)) && !near(vatFromGross(x, rateBp), y, tolerance(y))) {
        return { net: x, vat: y, gross: x + y };
      }
      if (rateBp > 0 && near(vatFromGross(x, rateBp), y, tolerance(y))) return { net: x - y, vat: y, gross: x };
    }
  }
  return null;
}

interface VatResult {
  lines: VatLine[];
  printedVatTotal: Minor | null;
  exempt: boolean;
  codeRates: Map<string, number>;
  ambiguous: number;
  notes: string[];
}

function detectVat(rows: Row[], total: Minor | null): VatResult {
  const lines: VatLine[] = [];
  const codeRates = new Map<string, number>();
  const notes: string[] = [];
  let printedVatTotal: Minor | null = null;
  let exempt = false;
  let ambiguous = 0;
  let roles: Role[] | null = null;
  let rolesAge = 99;
  /** The table header has a rate column ("%" or "RATE"), so a bare leading number is the rate. */
  let rateColumn = false;

  for (const r of rows) {
    rolesAge++;
    if (RE.vatRegNo.test(r.up)) continue;
    if (!RE.vatWord.test(r.up) && (RE.discountStrong.test(r.up) || RE.discountWeak.test(r.up))) continue;
    let rates = findRates(r.text);
    let amounts = r.amounts.map((a) => a.value);
    const hasVatWord = RE.vatWord.test(r.up);
    let leadCode: string | null = null;
    if (!rates.length && roles && rolesAge <= 8 && rateColumn && amounts.length) {
      // "9   13.76   1.24   15.00" or "B 13.5  1.57  0.21  1.78" under a "%  Net  Tax  Gross" header.
      const m = r.up.match(/^\s*(?:([A-Z])\s+)?(\d{1,2}(?:[.,]\d{1,2})?)\s/);
      if (m && amounts.length === roles.length && r.amounts[0].index >= m[0].length - 1) {
        const bp = parseRateBp(`${m[2]}%`);
        if (bp !== null) {
          rates = [{ bp, index: 0, length: 0 }];
          leadCode = m[1] ?? null;
        }
      } else if (amounts.length === roles.length + 1 && amounts[0] >= 0 && amounts[0] <= 3000) {
        rates = [{ bp: amounts[0], index: 0, length: 0 }]; // "13.50" printed as the rate
        amounts = amounts.slice(1);
      }
    }

    if (hasVatWord && RE.exempt.test(r.up)) {
      exempt = true;
      continue;
    }

    // Table header: "RATE  NET  VAT  GROSS"
    if (!amounts.length && !rates.length && (hasVatWord || /\bRATE\b/.test(r.up))) {
      const hr = headerRoles(r.up);
      if (hr) {
        roles = hr;
        rolesAge = 0;
        rateColumn = /%|\bRATE\b/.test(r.up);
      }
      continue;
    }
    if (amounts.length === 0 && rates.length === 1) {
      // Legend like "A = 23%" or "VAT CODE B 13.5%"
      const code = r.up.match(/(?:^|\s)([A-Z])\s*[=:\-]?\s*\d{1,2}(?:[.,]\d{1,2})?\s*%/);
      if (code) codeRates.set(code[1], rates[0].bp);
      continue;
    }

    const vatLike = rates.length === 1 && (rates[0].length === 0 || isVatRateRow(r) || (roles !== null && rolesAge <= 8));
    if (vatLike && amounts.length >= 1 && !RE.subtotal.test(r.up)) {
      const rateBp = rates[0].bp;
      const codeMatch = r.up.match(/(?:^|\s)([A-Z])(?:\s*[=:\-]\s*|\s+)\d{1,2}(?:[.,]\d{1,2})?\s*%/);
      const code = codeMatch ? codeMatch[1] : leadCode;
      if (code) codeRates.set(code, rateBp);
      const inTable = roles !== null && rolesAge <= 8;
      let assigned: Pick<VatLine, 'net' | 'vat' | 'gross'> | null = null;
      let source: VatLine['source'] = 'printed';

      if (inTable && roles && amounts.length === roles.length) {
        const map: Partial<Record<Role, Minor>> = {};
        roles.forEach((role, idx) => (map[role] = amounts[idx]));
        assigned = { net: map.net ?? null, vat: map.vat ?? null, gross: map.gross ?? null };
      } else {
        assigned = assignByHeuristic(rateBp, amounts);
      }

      if (!assigned && amounts.length === 1 && hasVatWord) {
        const v = amounts[0];
        const maxVat = total !== null ? vatFromGross(total, rateBp) + tolerance(v) : null;
        if (maxVat === null || v <= maxVat) assigned = { net: null, vat: v, gross: null };
      }
      if (!assigned) {
        ambiguous++;
        continue;
      }
      if (assigned.vat === null) {
        if (assigned.gross !== null && assigned.net !== null) assigned.vat = assigned.gross - assigned.net;
        else if (assigned.gross !== null) assigned.vat = vatFromGross(assigned.gross, rateBp);
        else if (assigned.net !== null) assigned.vat = vatFromNet(assigned.net, rateBp);
        if (assigned.vat !== null) source = 'calculated';
      }
      if (assigned.net === null && assigned.gross !== null && assigned.vat !== null) assigned.net = assigned.gross - assigned.vat;
      if (assigned.gross === null && assigned.net !== null && assigned.vat !== null) assigned.gross = assigned.net + assigned.vat;
      lines.push({ code, rateBp, ...assigned, source });
      continue;
    }

    // Data row of a rate-less VAT table ("2.60 0.60" under "NET  VAT"). The rate
    // is inferred later from net + VAT, so it is not required here.
    const tableDataRow = roles !== null && rolesAge <= 8 && rates.length === 0 && !RE.subtotal.test(r.up);
    if (tableDataRow && roles && amounts.length === roles.length && !/\bTOTALS?\b/.test(r.up)) {
      const map: Partial<Record<Role, Minor>> = {};
      roles.forEach((role, idx) => (map[role] = amounts[idx]));
      lines.push({ code: null, rateBp: null, net: map.net ?? null, vat: map.vat ?? null, gross: map.gross ?? null, source: 'printed' });
      continue;
    }

    // Totals row of a VAT table ("TOTAL 30.00 4.20 34.20") or a single VAT total line.
    if (rates.length === 0 && amounts.length >= 1 && !RE.subtotal.test(r.up)) {
      const inTable = roles !== null && rolesAge <= 8;
      if (inTable && roles && amounts.length === roles.length && /\bTOTALS?\b/.test(r.up)) {
        const vi = roles.indexOf('vat');
        if (vi >= 0) printedVatTotal = amounts[vi];
        continue;
      }
      if (hasVatWord && !RE.totalInclVat.test(r.up) && amounts.length === 1) {
        const v = amounts[0];
        if (total === null || v <= total) {
          if (printedVatTotal === null || /\bTOTAL\b/.test(r.up)) printedVatTotal = v;
        }
      }
    }
  }
  if (ambiguous) notes.push(`${ambiguous} VAT line(s) could not be interpreted reliably and were ignored.`);
  return { lines, printedVatTotal, exempt, codeRates, ambiguous, notes };
}

// ---------------------------------------------------------------- discounts

function isDiscountRow(r: Row): boolean {
  const v = lastAmount(r);
  if (v === null) return false;
  return RE.discountStrong.test(r.up) || (v < 0 && (RE.discountWeak.test(r.up) || letterCount(r.text) > 0));
}

/**
 * Total discount on the receipt: a printed total ("TOTAL SAVINGS 2.00",
 * "YOU SAVED 2.00") wins; otherwise the individual discount lines are summed.
 * Null when the receipt shows no discount.
 */
function detectDiscount(rows: Row[]): { value: Minor | null; lines: number } {
  let printed: Minor | null = null;
  let sumLines = 0;
  let lines = 0;
  for (const r of rows) {
    const v = lastAmount(r);
    if (v === null) continue;
    if (RE.discountTotal.test(r.up)) {
      printed = Math.abs(v);
      continue;
    }
    if (voucherTender.test(r.up) || RE.payment.test(r.up) || RE.vatWord.test(r.up) || RE.change.test(r.up)) continue;
    if (/\bTOTAL\b/.test(r.up) && !RE.discountStrong.test(r.up)) continue;
    if (isDiscountRow(r)) {
      sumLines += Math.abs(v);
      lines++;
    }
  }
  if (printed !== null) return { value: printed, lines };
  return { value: lines ? sumLines : null, lines };
}

// ---------------------------------------------------------------- items

/**
 * Internal only: line detection is still needed to calculate VAT from printed
 * per-item VAT codes. Items are not part of the saved/exported receipt.
 */
interface PricedLine {
  description: string;
  quantity: number | null;
  unitPrice: Minor | null;
  amount: Minor;
  vatCode: string | null;
}

function detectItems(rows: Row[], end: number): PricedLine[] {
  const items: PricedLine[] = [];
  let pendingQty: { qty: number; unit: Minor } | null = null;
  const stop = Math.min(end, rows.length);
  for (let i = 0; i < stop; i++) {
    const r = rows[i];
    if (!r.amounts.length) continue;
    if (RE.nonItem.test(r.up) || RE.headerRow.test(r.up) || isVatRateRow(r)) continue;
    if (isDiscountRow(r)) continue;
    if (findDatesInRow(r.text).length && letterCount(r.text) < 6) continue;

    const qtyMatch = r.text.match(RE.qty);
    const descPart = r.text.slice(0, r.amounts[0].index).replace(RE.qty, ' ');
    const description = descPart.replace(/^[*#\s]+|[*#\s:]+$/g, '').replace(/\s{2,}/g, ' ').trim();
    const amountTok = r.amounts[r.amounts.length - 1];
    const after = r.text.slice(amountTok.index + amountTok.length).trim().toUpperCase();
    const vatCode = /^[A-Z]$/.test(after) ? after : null;
    const qty = qtyMatch ? { qty: Number(qtyMatch[1]), unit: findAmounts(qtyMatch[0])[0]?.value ?? 0 } : null;

    if (letterCount(description) < 2) {
      // Quantity detail line on its own row ("2 @ 1.20   2.40" or "2 x 1.20").
      if (qty) {
        const prev = items[items.length - 1];
        if (prev && prev.quantity === null && near(prev.amount, qty.qty * qty.unit)) {
          prev.quantity = qty.qty;
          prev.unitPrice = qty.unit;
        } else {
          pendingQty = qty;
        }
      }
      continue;
    }
    const item: PricedLine = {
      description: description.slice(0, 80),
      quantity: qty?.qty ?? null,
      unitPrice: qty?.unit ?? (r.amounts.length >= 2 ? r.amounts[r.amounts.length - 2].value : null),
      amount: amountTok.value,
      vatCode,
    };
    if (item.quantity === null && item.unitPrice !== null && item.unitPrice === item.amount) item.unitPrice = null;
    if (pendingQty && near(pendingQty.qty * pendingQty.unit, item.amount)) {
      item.quantity = pendingQty.qty;
      item.unitPrice = pendingQty.unit;
    }
    pendingQty = null;
    items.push(item);
  }
  applyQuantityColumn(items);
  return items;
}

/**
 * Leading quantity column ("2  Cappuccino  €7.80"). Only applied when most items
 * start with a number, so a product name like "6 Eggs Omega 3" stays intact.
 * Never "2 Litre Milk" or "500g Butter".
 */
function applyQuantityColumn(items: PricedLine[]): void {
  const LEAD = /^(\d{1,2})\s+(?!(?:KG|G|L|LTR|LITRES?|ML|CL|PK|PACK|X)\b)([A-Za-zÀ-ÿ].*)$/i;
  const candidates = items.filter((it) => it.quantity === null && LEAD.test(it.description));
  if (candidates.length < 2 || candidates.length < items.length / 2) return;
  for (const it of candidates) {
    const m = it.description.match(LEAD)!;
    const q = Number(m[1]);
    if (q < 1) continue;
    it.quantity = q;
    it.description = m[2];
    it.unitPrice = it.amount % q === 0 ? it.amount / q : null;
  }
}

// ---------------------------------------------------------------- assemble

export function parseReceiptText(input: string | string[], options: ParseOptions): ReceiptDraft {
  const rows = toRows(input);
  const rawText = rows.map((r) => r.text).join('\n');
  const today = options.today ?? todayIso();
  const notes: string[] = [];

  const merchant = detectMerchant(rows);
  const date = detectDate(rows, today);
  const currency = detectCurrency(rawText, options.defaultCurrency);
  if (merchant.conflicting.length) {
    notes.push(`Two possible merchants were found (${[merchant.value, ...merchant.conflicting].join(', ')}). Please check the merchant name.`);
  }
  if (date.conflicting) {
    notes.push(`Several dates were printed (${date.candidates.join(', ')}). ${date.value} was used as the purchase date; please check it.`);
  }
  if (currency.conflicting.length) {
    notes.push(`More than one currency appears on this receipt (${[currency.currency, ...currency.conflicting].join(', ')}). Please check the currency.`);
  }
  const totals = detectTotals(rows);
  notes.push(...totals.notes);
  const vat = detectVat(rows, totals.total);
  notes.push(...vat.notes);
  // Items are kept internal: they are only needed for the printed-VAT-code calculation below.
  const items = detectItems(rows, totals.firstTotalsRow);
  const discount = detectDiscount(rows);
  const vatTableGross =
    vat.lines.length && vat.lines.every((l) => l.gross !== null) ? sum(vat.lines.map((l) => l.gross)) : null;

  const payments = detectPaymentTotals(rows, vatTableGross ?? totals.total);
  const netPaid = payments.paid - (payments.change ?? 0);
  if (payments.voucher) {
    if (vatTableGross !== null && totals.total !== null && vatTableGross - totals.total === payments.voucher
        && (netPaid === vatTableGross || netPaid === payments.voucher)) {
      totals.total = vatTableGross;
    }
    if (totals.total === netPaid) totals.totalScore += 1;
  }
  if (totals.total !== null && vatTableGross !== null && near(vatTableGross, totals.total, 1)) {
    totals.totalScore += 1;
  }
  // Internal line sum still corroborates a weak printed total, even though items are
  // no longer part of the draft or validation output.
  const itemsSum = sum(items.map((it) => it.amount));

  if (totals.total !== null && items.length && (near(itemsSum, totals.total, 1) || near(itemsSum - (discount.value ?? 0), totals.total, 1))) {
    totals.totalScore += 1;
  }

  // Payments and change are a separate cross-check. A mismatch is flagged for review; the
  // printed total is never replaced with a guessed figure.
  if (totals.total !== null && payments.paid > 0) {
    if (!near(netPaid, totals.total, 1)) {
      notes.push('The payments on this receipt do not add up to the total. Please check the total.');
      totals.totalScore = Math.min(totals.totalScore, 1);
    }
  }

  // Complete each VAT line from its printed values before aggregating, so one
  // unreadable cell does not discard an otherwise usable VAT breakdown.
  const knownRates = KNOWN_VAT_RATES_BP[options.region];
  const completedLines = vat.lines.map((line) => completeVatLine(line, knownRates));
  if (completedLines.some((l) => l.changed)) {
    notes.push('Some VAT line amounts were calculated from other printed amounts on the receipt.');
  }
  if (completedLines.some((l) => l.inferredRate)) {
    notes.push('A missing VAT rate was inferred from the printed net and VAT amounts.');
  }
  let vatLines = completedLines.map((l) => l.line);

  let vatAmount: Minor | null = null;
  let vatStatus: VatStatus = 'not_identified';
  let vatScore = 0;
  const allLinesHaveVat = vatLines.length > 0 && vatLines.every((l) => l.vat !== null);

  if (vat.printedVatTotal !== null) {
    vatAmount = vat.printedVatTotal;
    vatStatus = 'printed';
    vatScore = 2;
    if (allLinesHaveVat && near(sum(vatLines.map((l) => l.vat)), vatAmount, vatLines.length)) vatScore = 3;
  } else if (allLinesHaveVat) {
    vatAmount = sum(vatLines.map((l) => l.vat));
    // A complete printed breakdown is printed evidence even when no grand total is
    // printed; a line that had to be completed makes the aggregate calculated.
    vatStatus = vatLines.every((l) => l.source === 'printed') ? 'printed' : 'calculated';
    vatScore = vatStatus === 'printed' ? 2 : 1;
    if (totals.total !== null && vatLines.every((l) => l.gross !== null) && near(sum(vatLines.map((l) => l.gross)), totals.total, vatLines.length)) {
      vatScore += 1;
    }
  } else if (vatLines.length > 0) {
    notes.push('Some VAT rates were printed without amounts, so total VAT could not be determined.');
  } else if (vat.exempt) {
    vatAmount = 0;
    vatStatus = 'printed';
    vatScore = 2;
    notes.push('The receipt states that the sale is VAT exempt.');
  } else if (items.length && vat.codeRates.size && totals.total !== null) {
    // Every item carries a VAT code with a printed rate, and items add up to the
    // (VAT-inclusive) total: VAT per rate can be calculated from the gross amounts.
    const allCoded = items.every((it) => it.vatCode && vat.codeRates.has(it.vatCode));
    if (allCoded && near(sum(items.map((it) => it.amount)), totals.total, 1)) {
      const byCode = new Map<string, Minor>();
      for (const it of items) byCode.set(it.vatCode!, (byCode.get(it.vatCode!) ?? 0) + it.amount);
      vatLines = [...byCode.entries()].map(([code, gross]) => {
        const rateBp = vat.codeRates.get(code)!;
        const v = vatFromGross(gross, rateBp);
        return { code, rateBp, net: gross - v, vat: v, gross, source: 'calculated' as const };
      });
      vatAmount = sum(vatLines.map((l) => l.vat));
      vatStatus = 'calculated';
      vatScore = 1;
      notes.push('VAT was calculated from the printed VAT codes and rates of each item.');
    }
  }

  // Cross-check the VAT breakdown. A failure lowers confidence and adds a note so the
  // review screen asks the user to check it; values are not silently recalculated.
  const brokenVatLines = vatLines.filter(
    (l) => l.net !== null && l.vat !== null && l.gross !== null && Math.abs(l.net + l.vat - l.gross) > 1,
  );
  if (brokenVatLines.length) {
    notes.push('Some VAT lines do not add up (net + VAT does not equal gross). Please check the VAT breakdown.');
    vatScore = Math.min(vatScore, 1);
  }
  if (totals.total !== null && vatLines.length && vatLines.every((l) => l.gross !== null)) {
    const gross = sum(vatLines.map((l) => l.gross));
    const matchesTotal = near(gross, totals.total, vatLines.length);
    const matchesSubtotal = totals.subtotal !== null && near(gross, totals.subtotal, vatLines.length);
    const matchesBeforeDiscount =
      discount.value !== null && near(gross, totals.total + discount.value, vatLines.length);
    if (!matchesTotal && !matchesSubtotal && !matchesBeforeDiscount) {
      notes.push('The VAT breakdown does not cover the receipt total. Please check the VAT lines.');
      vatScore = Math.min(vatScore, 1);
    }
  }

  let vatTreatment: VatTreatment = 'unknown';
  const rates = new Set(vatLines.map((l) => l.rateBp).filter((r): r is number => r !== null));
  if (vat.exempt && vatLines.length === 0) vatTreatment = 'exempt';
  else if (rates.size === 1 && rates.has(0)) vatTreatment = 'zero_rated';
  else if (rates.size > 1) vatTreatment = 'mixed';
  else if (rates.size === 1) vatTreatment = 'standard';

  const known = KNOWN_VAT_RATES_BP[options.region];
  if (known.length && [...rates].some((r) => !known.includes(r))) {
    notes.push('A VAT rate on this receipt is not a standard rate for the selected region. Please check it.');
  }

  const sources: FieldSources = {
    merchant: merchant.value ? (merchant.conflicting.length ? 'conflict' : 'printed') : 'unidentified',
    date: date.value ? (date.conflicting || date.confidence === 'low' ? 'conflict' : 'printed') : 'unidentified',
    currency: currency.detected ? 'printed' : 'unidentified',
    subtotal: totals.subtotal !== null ? 'printed' : 'unidentified',
    discount: discount.value !== null ? 'printed' : 'unidentified',
    vat: vatValueSource(vatStatus, vatAmount),
    total: totals.total !== null ? 'printed' : 'unidentified',
  };

  const base: ReceiptDraft = {
    merchant: merchant.value,
    date: date.value,
    ...(date.candidates.length > 1 ? { dateCandidates: date.candidates } : {}),
    currency: currency.currency,
    currencyDetected: currency.detected,
    sources,
    subtotal: totals.subtotal,
    discount: discount.value,
    voucher: payments.voucher,
    vat: vatAmount,
    total: totals.total,
    vatStatus,
    vatTreatment,
    vatLines,
    confidence: {
      merchant: merchant.confidence,
      date: date.confidence,
      total: confidenceFromScore(totals.totalScore),
      vat: confidenceFromScore(vatScore),
    },
    notes,
    rawText,
    source: 'ocr',
  };

  // Fill values that are mathematically implied by printed ones, keeping their
  // provenance so review can label them Calculated rather than Printed.
  const derived = deriveDraftValues(base, { region: options.region });
  if (derived.total !== null && derived.sources.total === 'calculated') {
    derived.confidence = { ...derived.confidence, total: derived.confidence.total === 'none' ? 'medium' : derived.confidence.total };
  }
  return derived;
}

/** True when ordinary parsing found too little to be useful (AI may help). */
export function isWeakExtraction(d: ReceiptDraft): boolean {
  return d.total === null || d.confidence.total === 'low' || (d.vatStatus === 'not_identified' && /VAT|TAX/i.test(d.rawText));
}
