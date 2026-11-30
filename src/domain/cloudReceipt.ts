import type { Receipt, ReceiptItem, VatLine, VatStatus, VatTreatment, ExtractionSource } from './types';

export interface CloudReceiptPayload {
  merchant: string | null;
  date: string | null;
  currency: string;
  subtotal: number | null;
  discount: number | null;
  vat: number | null;
  total: number;
  vatStatus: VatStatus;
  vatTreatment: VatTreatment;
  items: ReceiptItem[];
  vatLines: VatLine[];
  source: ExtractionSource;
  note: string | null;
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
    vat: receipt.vat,
    total: receipt.total,
    vatStatus: receipt.vatStatus,
    vatTreatment: receipt.vatTreatment,
    items: receipt.items.map((item) => ({
      description: item.description,
      quantity: item.quantity,
      unitPrice: item.unitPrice,
      amount: item.amount,
      vatCode: item.vatCode,
    })),
    vatLines: receipt.vatLines.map((line) => ({
      code: line.code,
      rateBp: line.rateBp,
      net: line.net,
      vat: line.vat,
      gross: line.gross,
      source: line.source,
    })),
    source: receipt.source,
    note: receipt.note,
    createdAt: receipt.createdAt,
    updatedAt: receipt.updatedAt,
  };
}
