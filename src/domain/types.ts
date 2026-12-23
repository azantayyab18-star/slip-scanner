import type { Minor } from './money';

/**
 * How the receipt's VAT figure was obtained.
 * - printed: the VAT amount is printed on the receipt.
 * - calculated: derived from a printed rate plus a printed net or gross basis.
 * - estimated: derived from a rate the user chose (not evidenced by the receipt).
 * - not_identified: no reliable VAT figure. Never treated as zero.
 */
export type VatStatus = 'printed' | 'calculated' | 'estimated' | 'not_identified';

/** Tax treatment, only set when evidence supports it. */
export type VatTreatment = 'standard' | 'zero_rated' | 'exempt' | 'mixed' | 'unknown';

export type ExtractionSource = 'ocr' | 'ocr_ai' | 'manual';

/**
 * Where a displayed value came from.
 * - printed: read from the receipt text.
 * - calculated: derived from reliable printed values (the reason is shown).
 * - estimated: based on a rate the user chose, not evidenced by the receipt.
 * - verified: entered or corrected by the user on the review screen.
 * - conflict: found, but two printed values disagree (the receipt shows several dates).
 * - unidentified: not found, not readable, or not derivable.
 */
export type ValueSource = 'printed' | 'calculated' | 'estimated' | 'verified' | 'conflict' | 'unidentified';

export interface FieldSources {
  merchant: ValueSource;
  date: ValueSource;
  currency: ValueSource;
  subtotal: ValueSource;
  discount: ValueSource;
  vat: ValueSource;
  total: ValueSource;
}

export interface VatLine {
  /** Letter/code printed on the receipt (e.g. "A"), if any. */
  code: string | null;
  rateBp: number | null;
  net: Minor | null;
  vat: Minor | null;
  gross: Minor | null;
  source: 'printed' | 'calculated' | 'estimated' | 'verified';
  /** How the rate was obtained, when it differs from the amounts. */
  rateSource?: ValueSource;
}

export type FieldConfidence = 'high' | 'medium' | 'low' | 'none';

export interface ReceiptDraft {
  merchant: string | null;
  /** ISO date YYYY-MM-DD */
  date: string | null;
  currency: string;
  /** Whether the currency was evidenced on the receipt or assumed from settings. */
  currencyDetected: boolean;
  /** Per-field provenance shown on the review screen. */
  sources: FieldSources;
  /** Every date printed on the receipt, when more than one was found. */
  dateCandidates?: string[];
  subtotal: Minor | null;
  /** Total discount/savings shown on the receipt (positive). Null when none is shown. */
  discount: Minor | null;
  /** Voucher tender included in total, stored separately from savings. */
  voucher?: Minor | null;
  vat: Minor | null;
  total: Minor | null;
  vatStatus: VatStatus;
  vatTreatment: VatTreatment;
  vatLines: VatLine[];
  confidence: {
    merchant: FieldConfidence;
    date: FieldConfidence;
    total: FieldConfidence;
    vat: FieldConfidence;
  };
  /** Notes about how values were derived (shown to the user). */
  notes: string[];
  rawText: string;
  source: ExtractionSource;
}

export interface Receipt extends Omit<ReceiptDraft, 'confidence' | 'notes' | 'currencyDetected' | 'sources' | 'dateCandidates'> {
  /** Persisted provenance. Absent on receipts saved by older app versions. */
  sources?: FieldSources;
  dateCandidates?: string[];
  id: string;
  imageUri: string | null;
  voucherImageUri?: string | null;
  note: string | null;
  createdAt: string;
  updatedAt: string;
  total: Minor;
  organizationId?: string | null;
  ownerUserId?: string | null;
  cloudSyncStatus?: 'local_only' | 'pending' | 'synced';
}

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface ValidationIssue {
  code: string;
  severity: IssueSeverity;
  message: string;
  /** The form field the user should check, when the issue is field-specific. */
  field?: 'merchant' | 'date' | 'total' | 'subtotal' | 'discount' | 'vat';
}
