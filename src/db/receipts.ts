import type { Receipt, ReceiptItem, VatLine, VatStatus, VatTreatment, ExtractionSource } from '../domain/types';
import type { Db, SqlParam } from './schema';

interface ReceiptRow {
  id: string;
  merchant: string | null;
  purchase_date: string | null;
  currency: string;
  subtotal_minor: number | null;
  discount_minor: number | null;
  vat_minor: number | null;
  total_minor: number;
  vat_status: VatStatus;
  vat_treatment: VatTreatment;
  image_uri: string | null;
  raw_text: string;
  source: ExtractionSource;
  note: string | null;
  created_at: string;
  updated_at: string;
}

interface ItemRow {
  receipt_id: string;
  description: string;
  quantity: number | null;
  unit_price_minor: number | null;
  amount_minor: number;
  vat_code: string | null;
}

interface VatRow {
  receipt_id: string;
  code: string | null;
  rate_bp: number | null;
  net_minor: number | null;
  vat_minor: number | null;
  gross_minor: number | null;
  source: VatLine['source'];
}

export type ReceiptInput = Omit<Receipt, 'id' | 'createdAt' | 'updatedAt'>;

/** Lightweight row for lists and statistics (no items/raw text). */
export type ReceiptSummary = Omit<Receipt, 'items' | 'vatLines' | 'rawText'> & { itemCount: number };

export function newId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `r_${Date.now().toString(36)}_${rand}`;
}

function rowToSummary(r: ReceiptRow & { item_count?: number }): ReceiptSummary {
  return {
    id: r.id,
    merchant: r.merchant,
    date: r.purchase_date,
    currency: r.currency,
    subtotal: r.subtotal_minor,
    discount: r.discount_minor,
    vat: r.vat_minor,
    total: r.total_minor,
    vatStatus: r.vat_status,
    vatTreatment: r.vat_treatment,
    imageUri: r.image_uri,
    source: r.source,
    note: r.note,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    itemCount: r.item_count ?? 0,
  };
}

async function writeChildren(db: Db, id: string, items: ReceiptItem[], vatLines: VatLine[]) {
  await db.runAsync('DELETE FROM receipt_items WHERE receipt_id = ?', [id]);
  await db.runAsync('DELETE FROM vat_lines WHERE receipt_id = ?', [id]);
  for (const [i, it] of items.entries()) {
    await db.runAsync(
      `INSERT INTO receipt_items (receipt_id, position, description, quantity, unit_price_minor, amount_minor, vat_code)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, i, it.description, it.quantity, it.unitPrice, it.amount, it.vatCode],
    );
  }
  for (const [i, l] of vatLines.entries()) {
    await db.runAsync(
      `INSERT INTO vat_lines (receipt_id, position, code, rate_bp, net_minor, vat_minor, gross_minor, source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, i, l.code, l.rateBp, l.net, l.vat, l.gross, l.source],
    );
  }
}

function receiptParams(r: ReceiptInput): SqlParam[] {
  return [
    r.merchant?.trim() || null,
    r.date,
    r.currency,
    r.subtotal,
    r.discount,
    r.vat,
    r.total,
    r.vatStatus,
    r.vatTreatment,
    r.imageUri,
    r.rawText,
    r.source,
    r.note,
  ];
}

export async function insertReceipt(db: Db, input: ReceiptInput, id = newId(), now = new Date().toISOString()): Promise<string> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO receipts (merchant, purchase_date, currency, subtotal_minor, discount_minor, vat_minor, total_minor, vat_status,
         vat_treatment, image_uri, raw_text, source, note, id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [...receiptParams(input), id, now, now],
    );
    await writeChildren(db, id, input.items, input.vatLines);
  });
  return id;
}

export async function updateReceipt(db: Db, id: string, input: ReceiptInput, now = new Date().toISOString()): Promise<void> {
  await db.withTransactionAsync(async () => {
    const res = await db.runAsync(
      `UPDATE receipts SET merchant = ?, purchase_date = ?, currency = ?, subtotal_minor = ?, discount_minor = ?, vat_minor = ?,
         total_minor = ?, vat_status = ?, vat_treatment = ?, image_uri = ?, raw_text = ?, source = ?, note = ?,
         updated_at = ?
       WHERE id = ?`,
      [...receiptParams(input), now, id],
    );
    if (res.changes === 0) throw new Error('Receipt not found');
    await writeChildren(db, id, input.items, input.vatLines);
  });
}

export async function getReceipt(db: Db, id: string): Promise<Receipt | null> {
  const row = await db.getFirstAsync<ReceiptRow>('SELECT * FROM receipts WHERE id = ?', [id]);
  if (!row) return null;
  const items = await db.getAllAsync<ItemRow>('SELECT * FROM receipt_items WHERE receipt_id = ? ORDER BY position', [id]);
  const vat = await db.getAllAsync<VatRow>('SELECT * FROM vat_lines WHERE receipt_id = ? ORDER BY position', [id]);
  const { itemCount: _ignored, ...summary } = rowToSummary(row);
  return {
    ...summary,
    rawText: row.raw_text,
    items: items.map((i) => ({
      description: i.description,
      quantity: i.quantity,
      unitPrice: i.unit_price_minor,
      amount: i.amount_minor,
      vatCode: i.vat_code,
    })),
    vatLines: vat.map((v) => ({
      code: v.code,
      rateBp: v.rate_bp,
      net: v.net_minor,
      vat: v.vat_minor,
      gross: v.gross_minor,
      source: v.source,
    })),
  };
}

export interface ListFilter {
  search?: string;
  from?: string | null;
  to?: string | null;
  limit?: number;
}

/** Effective date: printed purchase date, or the save date when none was found. */
const EFFECTIVE_DATE = `COALESCE(r.purchase_date, substr(r.created_at, 1, 10))`;

export async function listReceipts(db: Db, filter: ListFilter = {}): Promise<ReceiptSummary[]> {
  const where: string[] = [];
  const params: SqlParam[] = [];
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(
      `(r.merchant LIKE ? ESCAPE '\\' OR r.note LIKE ? ESCAPE '\\' OR EXISTS (SELECT 1 FROM receipt_items i WHERE i.receipt_id = r.id AND i.description LIKE ? ESCAPE '\\'))`,
    );
    params.push(q, q, q);
  }
  if (filter.from) {
    where.push(`${EFFECTIVE_DATE} >= ?`);
    params.push(filter.from);
  }
  if (filter.to) {
    where.push(`${EFFECTIVE_DATE} <= ?`);
    params.push(filter.to);
  }
  const sql = `SELECT r.*, (SELECT COUNT(*) FROM receipt_items i WHERE i.receipt_id = r.id) AS item_count
    FROM receipts r ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY ${EFFECTIVE_DATE} DESC, r.created_at DESC
    ${filter.limit ? `LIMIT ${Math.max(1, Math.floor(filter.limit))}` : ''}`;
  const rows = await db.getAllAsync<ReceiptRow & { item_count: number }>(sql, params);
  return rows.map(rowToSummary);
}

export async function deleteReceipt(db: Db, id: string): Promise<{ imageUri: string | null } | null> {
  const row = await db.getFirstAsync<{ image_uri: string | null }>('SELECT image_uri FROM receipts WHERE id = ?', [id]);
  if (!row) return null;
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM receipt_items WHERE receipt_id = ?', [id]);
    await db.runAsync('DELETE FROM vat_lines WHERE receipt_id = ?', [id]);
    await db.runAsync('DELETE FROM receipts WHERE id = ?', [id]);
  });
  return { imageUri: row.image_uri };
}

export async function deleteAllReceipts(db: Db): Promise<void> {
  await db.withTransactionAsync(async () => {
    await db.runAsync('DELETE FROM receipt_items', []);
    await db.runAsync('DELETE FROM vat_lines', []);
    await db.runAsync('DELETE FROM receipts', []);
  });
}

export async function countReceipts(db: Db): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM receipts', []);
  return row?.n ?? 0;
}
