import { KNOWN_VAT_RATES_BP, type SupportedRegion } from '../config/app';
import { divRound, formatRate, sum, vatFromGross, vatFromNet, type Minor } from './money';
import type { FieldSources, ReceiptDraft, ValueSource, VatLine, VatStatus } from './types';

/**
 * Derivation rules shared by the parser, the AI merge and the review screen.
 *
 * The engine only fills values that are mathematically implied by other reliable
 * values. It never overwrites a printed value, never invents a value from a rate
 * alone, and never distributes an unknown amount across lines.
 */

const MAX_VAT_BP = 3000;

/** Read the printed bottle-deposit line, if any. Returns null when it is not printed. */
export function readPrintedDeposit(rawText: string | undefined): Minor | null {
  const m = /DEPOSIT\s+PA[I1L]D\D*?(\d+)[.,](\d{2})/i.exec(rawText ?? '');
  return m ? Number(m[1]) * 100 + Number(m[2]) : null;
}

/**
 * Infer a VAT rate from printed net and VAT amounts.
 *
 * When the region has known rates, the result must match one of them within one
 * cent of normal rounding; otherwise the rate stays unidentified. When the region
 * has no rate table, an exact basis-point rate is accepted only if it reproduces
 * the printed VAT exactly (within one cent).
 */
export function inferRateBp(net: Minor | null, vat: Minor | null, knownRates: number[]): number | null {
  if (net === null || vat === null || net <= 0 || vat < 0) return null;
  const matches = knownRates.filter((bp) => Math.abs(vatFromNet(net, bp) - vat) <= 1);
  if (matches.length) {
    if (matches.length === 1) return matches[0];
    // Several rates round to the same cent on a very small amount: pick the closest.
    const target = (vat * 10000) / net;
    return [...matches].sort((a, b) => Math.abs(a - target) - Math.abs(b - target))[0];
  }
  if (knownRates.length) return null;
  const bp = divRound(vat * 10000, net);
  if (bp < 0 || bp > MAX_VAT_BP) return null;
  return Math.abs(vatFromNet(net, bp) - vat) <= 1 ? bp : null;
}

/**
 * Complete one VAT line from its printed values: derive the missing gross, net or
 * VAT amount, and infer a missing rate from net + VAT. Derived fields are marked
 * calculated; printed fields keep their source.
 */
export function completeVatLine(line: VatLine, knownRates: number[]): { line: VatLine; changed: boolean; inferredRate: boolean } {
  let { rateBp, net, vat, gross } = line;
  let changed = false;
  let inferredRate = false;
  let rateSource: ValueSource | undefined = line.rateSource;

  // Same tax basis: gross = net + VAT. Fill whichever single amount is missing.
  if (gross === null && net !== null && vat !== null) {
    gross = net + vat;
    changed = true;
  } else if (vat === null && net !== null && gross !== null) {
    vat = gross - net;
    changed = true;
  } else if (net === null && vat !== null && gross !== null) {
    net = gross - vat;
    changed = true;
  } else if (vat === null && net !== null && rateBp !== null) {
    vat = vatFromNet(net, rateBp);
    if (gross === null) gross = net + vat;
    changed = true;
  } else if (vat === null && gross !== null && rateBp !== null) {
    // The line printed a gross amount and a rate: VAT is contained in the gross.
    vat = vatFromGross(gross, rateBp);
    net = gross - vat;
    changed = true;
  }

  if (rateBp === null && net !== null && vat !== null) {
    rateBp = inferRateBp(net, vat, knownRates);
    if (rateBp !== null) {
      inferredRate = true;
      rateSource = 'calculated';
      if (gross === null) gross = net + vat;
    }
  }

  return {
    line: { ...line, rateBp, net, vat, gross, rateSource, source: changed ? 'calculated' : line.source },
    changed,
    inferredRate,
  };
}

/** Remove exact duplicate VAT lines, which are common when AI repeats a table. */
export function dedupeVatLines(lines: VatLine[]): VatLine[] {
  const seen = new Set<string>();
  const out: VatLine[] = [];
  for (const line of lines) {
    const key = `${line.rateBp ?? ''}|${line.net ?? ''}|${line.vat ?? ''}|${line.gross ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(line);
  }
  return out;
}

export interface DeriveResult {
  subtotal: Minor | null;
  vat: Minor | null;
  total: Minor | null;
  vatStatus: VatStatus;
  vatLines: VatLine[];
  sources: FieldSources;
  notes: string[];
}

export function deriveReceiptValues(
  input: {
    subtotal: Minor | null;
    discount: Minor | null;
    vat: Minor | null;
    total: Minor | null;
    vatStatus: VatStatus;
    vatLines: VatLine[];
    sources: FieldSources;
    notes: string[];
    rawText?: string;
  },
  opts: { region: SupportedRegion },
): DeriveResult {
  const known = KNOWN_VAT_RATES_BP[opts.region] ?? [];
  const notes = [...input.notes];
  const addNote = (note: string) => {
    if (!notes.includes(note)) notes.push(note);
  };

  let lineChanged = false;
  let rateInferred = false;
  const vatLines = dedupeVatLines(input.vatLines).map((line) => {
    const r = completeVatLine(line, known);
    lineChanged ||= r.changed;
    rateInferred ||= r.inferredRate;
    return r.line;
  });
  if (lineChanged) addNote('Some VAT line amounts were calculated from other printed amounts on the receipt.');
  if (rateInferred) addNote('A missing VAT rate was inferred from the printed net and VAT amounts.');

  let vatStatus = input.vatStatus;
  let vat = input.vat;
  let vatSource: ValueSource =
    vat === null
      ? 'unidentified'
      : input.sources.vat === 'verified'
        ? 'verified'
        : vatStatus === 'printed'
          ? 'printed'
          : vatStatus === 'estimated'
            ? 'estimated'
            : 'calculated';

  // Aggregate VAT from complete lines. This is a calculation, never a printed total.
  if (vat === null && vatLines.length && vatLines.every((l) => l.vat !== null)) {
    vat = sum(vatLines.map((l) => l.vat));
    vatStatus = 'calculated';
    // The sum is a derivation even when every line was printed.
    vatSource = 'calculated';
    addNote('Total VAT was calculated from the printed VAT lines.');
  }
  if (vat !== null && vatStatus === 'not_identified') {
    vatStatus = vatSource === 'printed' ? 'printed' : 'calculated';
  }
  if (vatStatus === 'estimated') vatSource = 'estimated';

  const discount = input.discount;
  const deposit = readPrintedDeposit(input.rawText);
  const depositAmount = deposit ?? 0;

  let subtotal = input.subtotal;
  // Preserve a value the user verified or the parser already labelled calculated;
  // only a previously unlabelled number becomes printed.
  let subtotalSource: ValueSource =
    subtotal !== null
      ? input.sources.subtotal === 'verified'
        ? 'verified'
        : input.sources.subtotal === 'calculated'
          ? 'calculated'
          : 'printed'
      : 'unidentified';
  const completeNet = vatLines.length > 0 && vatLines.every((l) => l.net !== null && l.gross !== null);

  // Only derive a subtotal when the VAT breakdown proves the tax basis: the net
  // sum is the subtotal before VAT. Discounts and deposits can move the total
  // outside the table, so skip those cases rather than guess.
  if (subtotal === null && completeNet && discount === null && depositAmount === 0) {
    const netSum = sum(vatLines.map((l) => l.net));
    const grossSum = sum(vatLines.map((l) => l.gross));
    // With a printed total, the breakdown must account for it before the net sum
    // is accepted as the subtotal. Without a total, the table is the only evidence.
    const breakdownCoversTotal = input.total === null || Math.abs(grossSum - input.total) <= vatLines.length;
    if (breakdownCoversTotal) {
      subtotal = netSum;
      subtotalSource = 'calculated';
      addNote('Subtotal was calculated from the net amounts in the VAT breakdown.');
    }
  }
  if (subtotal === null && input.total !== null && vat !== null && vat === 0 && discount === null && depositAmount === 0) {
    subtotal = input.total;
    subtotalSource = 'calculated';
    addNote('Subtotal equals the total because the receipt has no VAT or discount.');
  }

  let total = input.total;
  let totalSource: ValueSource =
    total !== null
      ? input.sources.total === 'verified'
        ? 'verified'
        : input.sources.total === 'calculated'
          ? 'calculated'
          : 'printed'
      : 'unidentified';
  if (total === null) {
    const grossComplete = vatLines.length > 0 && vatLines.every((l) => l.gross !== null);
    const netComplete = vatLines.length > 0 && vatLines.every((l) => l.net !== null);
    if (grossComplete && discount === null && depositAmount === 0) {
      total = sum(vatLines.map((l) => l.gross));
      totalSource = 'calculated';
      addNote('Total was calculated from the gross amounts in the VAT breakdown.');
    } else if (
      subtotal !== null &&
      vat !== null &&
      discount === null &&
      depositAmount === 0 &&
      (vat === 0 || (netComplete && Math.abs(sum(vatLines.map((l) => l.net)) - subtotal) <= 1))
    ) {
      total = subtotal + vat;
      totalSource = 'calculated';
      addNote('Total was calculated as subtotal plus VAT.');
    } else if (subtotal !== null && vat === 0 && depositAmount === 0 && discount !== null) {
      total = subtotal - discount;
      totalSource = 'calculated';
      addNote('Total was calculated from the subtotal minus the printed discount.');
    }
  }

  // A negative derived total is not a usable receipt; keep it missing and let review decide.
  if (total !== null && total < 0) {
    total = null;
    totalSource = 'unidentified';
  }

  const sources: FieldSources = {
    ...input.sources,
    subtotal: subtotalSource,
    discount:
      discount !== null
        ? input.sources.discount === 'verified'
          ? 'verified'
          : input.sources.discount === 'calculated'
            ? 'calculated'
            : 'printed'
        : input.sources.discount,
    vat: vatSource,
    total: totalSource,
  };

  return { subtotal, vat, total, vatStatus, vatLines, sources, notes };
}

/**
 * Run the derivation rules over a full draft. Idempotent: printed values are kept,
 * derived values are labelled, and notes are not duplicated.
 */
export function deriveDraftValues(draft: ReceiptDraft, opts: { region: SupportedRegion }): ReceiptDraft {
  const d = deriveReceiptValues(
    {
      subtotal: draft.subtotal,
      discount: draft.discount,
      vat: draft.vat,
      total: draft.total,
      vatStatus: draft.vatStatus,
      vatLines: draft.vatLines,
      sources: draft.sources,
      notes: draft.notes,
      rawText: draft.rawText,
    },
    opts,
  );
  return {
    ...draft,
    subtotal: d.subtotal,
    vat: d.vat,
    total: d.total,
    vatStatus: d.vatStatus,
    vatLines: d.vatLines,
    sources: d.sources,
    notes: d.notes,
  };
}

/** Compact label used by the review screen for a calculated or uncertain value. */
export function sourceLabel(source: ValueSource | undefined): string | undefined {
  switch (source) {
    case 'calculated':
      return 'Calculated · please check';
    case 'estimated':
      return 'Estimated · not printed';
    case 'conflict':
      return 'Needs review · conflicting evidence';
    case 'unidentified':
      return 'Not identified';
    case 'verified':
      return 'Verified by you';
    default:
      return undefined;
  }
}

export function rateLabel(rateBp: number | null): string {
  return rateBp !== null ? formatRate(rateBp) : 'rate unidentified';
}
