import type { FieldSources, Receipt, VatLine, VatStatus, VatTreatment, ExtractionSource } from './types';

export interface CloudReceiptPayload {
  merchant: string | null;
  date: string | null;
  currency: string;
  subtotal: number | null;
  discount: number | null;
  voucher?: number | null;
  vat: number | null;
  total: number;
  vatStatus: VatStatus;
  vatTreatment: VatTreatment;
  vatLines: VatLine[];
  source: ExtractionSource;
  note: string | null;
  /** Additive provenance keys; older clients ignore them and older payloads omit them. */
  sources?: FieldSources;
  dateCandidates?: string[];
  createdAt: string;
  updatedAt: string;
}

export function toCloudReceiptPayload(receipt: Receipt): CloudReceiptPayload {
  return {
    merchant: receipt.merchant,
    date: receipt.date,
    currency: receipt.currency,
    subtotal: receipt.subtotal,
    discount: receipt.discount,
    ...(receipt.voucher != null ? { voucher: receipt.voucher } : {}),
    vat: receipt.vat,
    total: receipt.total,
    vatStatus: receipt.vatStatus,
    vatTreatment: receipt.vatTreatment,
    vatLines: receipt.vatLines.map((line) => ({
      code: line.code,
      rateBp: line.rateBp,
      net: line.net,
      vat: line.vat,
      gross: line.gross,
      source: line.source,
      ...(line.rateSource ? { rateSource: line.rateSource } : {}),
    })),
    source: receipt.source,
    note: receipt.note,
    ...(receipt.sources ? { sources: receipt.sources } : {}),
    ...(receipt.dateCandidates?.length ? { dateCandidates: receipt.dateCandidates } : {}),
    createdAt: receipt.createdAt,
    updatedAt: receipt.updatedAt,
  };
}
