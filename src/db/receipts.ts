import type { FieldSources, Receipt, VatLine, VatStatus, VatTreatment, ExtractionSource } from '../domain/types';
import type { Db, SqlParam } from './schema';

interface ReceiptRow {
  id: string;
  merchant: string | null;
  purchase_date: string | null;
  currency: string;
  subtotal_minor: number | null;
  discount_minor: number | null;
  voucher_minor: number | null;
  vat_minor: number | null;
  total_minor: number;
  vat_status: VatStatus;
  vat_treatment: VatTreatment;
  image_uri: string | null;
  voucher_image_uri: string | null;
  raw_text: string;
  source: ExtractionSource;
  note: string | null;
  created_at: string;
  updated_at: string;
  organization_id: string | null;
  owner_user_id: string | null;
  cloud_sync_status: 'local_only' | 'pending' | 'synced';
  field_sources: string | null;
  date_candidates: string | null;
}

interface VatRow {
  receipt_id: string;
  code: string | null;
  rate_bp: number | null;
  net_minor: number | null;
  vat_minor: number | null;
  gross_minor: number | null;
  source: VatLine['source'];
  rate_source: VatLine['rateSource'] | null;
}

export type ReceiptInput = Omit<Receipt, 'id' | 'createdAt' | 'updatedAt'>;

/** Lightweight row for lists and statistics (no raw text). */
export type ReceiptSummary = Omit<Receipt, 'vatLines' | 'rawText'> & { organizationId: string | null };

export interface ReceiptOwnership {
  ownerUserId: string | null;
  organizationId: string | null;
  cloudSyncStatus?: 'local_only' | 'pending' | 'synced';
}

export function newId(): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `r_${Date.now().toString(36)}_${rand}`;
}

/** JSON columns are written by this app only; ignore anything unreadable. */
function parseJson<T>(raw: string | null): T | undefined {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return undefined;
  }
}

function serializeSources(sources: FieldSources | undefined): SqlParam {
  return sources ? JSON.stringify(sources) : null;
}

function serializeCandidates(dates: string[] | undefined): SqlParam {
  return dates && dates.length ? JSON.stringify(dates) : null;
}

function rowToSummary(r: ReceiptRow): ReceiptSummary {
  return {
    sources: parseJson<FieldSources>(r.field_sources),
    dateCandidates: parseJson<string[]>(r.date_candidates),
    id: r.id,
    merchant: r.merchant,
    date: r.purchase_date,
    currency: r.currency,
    subtotal: r.subtotal_minor,
    discount: r.discount_minor,
    voucher: r.voucher_minor,
    vat: r.vat_minor,
    total: r.total_minor,
    vatStatus: r.vat_status,
    vatTreatment: r.vat_treatment,
    imageUri: r.image_uri,
    voucherImageUri: r.voucher_image_uri,
    source: r.source,
    note: r.note,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    organizationId: r.organization_id,
    ownerUserId: r.owner_user_id,
    cloudSyncStatus: r.cloud_sync_status,
  };
}

async function writeChildren(db: Db, id: string, vatLines: VatLine[]) {
  // Old receipts may still have item rows from earlier app versions. They are left in
  // place on insert, and cleaned up when the receipt is updated or deleted.
  await db.runAsync('DELETE FROM receipt_items WHERE receipt_id = ?', [id]);
  await db.runAsync('DELETE FROM vat_lines WHERE receipt_id = ?', [id]);
  for (const [i, l] of vatLines.entries()) {
    await db.runAsync(
      `INSERT INTO vat_lines (receipt_id, position, code, rate_bp, net_minor, vat_minor, gross_minor, source, rate_source)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, i, l.code, l.rateBp, l.net, l.vat, l.gross, l.source, l.rateSource ?? null],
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
    r.voucher ?? null,
    r.vat,
    r.total,
    r.vatStatus,
    r.vatTreatment,
    r.imageUri,
    r.voucherImageUri ?? null,
    r.rawText,
    r.source,
    r.note,
    serializeSources(r.sources),
    serializeCandidates(r.dateCandidates),
  ];
}

export async function insertReceipt(
  db: Db,
  input: ReceiptInput,
  id = newId(),
  now = new Date().toISOString(),
  ownership: ReceiptOwnership = { ownerUserId: null, organizationId: null },
): Promise<string> {
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO receipts (merchant, purchase_date, currency, subtotal_minor, discount_minor, voucher_minor, vat_minor, total_minor, vat_status,
         vat_treatment, image_uri, voucher_image_uri, raw_text, source, note, field_sources, date_candidates,
         id, created_at, updated_at, organization_id, owner_user_id, cloud_sync_status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        ...receiptParams(input),
        id,
        now,
        now,
        ownership.organizationId,
        ownership.ownerUserId,
        ownership.cloudSyncStatus ?? (ownership.ownerUserId ? 'pending' : 'local_only'),
      ],
    );
    await writeChildren(db, id, input.vatLines);
  });
  return id;
}

export async function updateReceipt(
  db: Db,
  id: string,
  input: ReceiptInput,
  now = new Date().toISOString(),
  ownership?: ReceiptOwnership,
): Promise<void> {
  await db.withTransactionAsync(async () => {
    const res = ownership
      ? await db.runAsync(
          `UPDATE receipts SET merchant = ?, purchase_date = ?, currency = ?, subtotal_minor = ?, discount_minor = ?, voucher_minor = ?, vat_minor = ?,
             total_minor = ?, vat_status = ?, vat_treatment = ?, image_uri = ?, voucher_image_uri = ?, raw_text = ?, source = ?, note = ?,
             field_sources = ?, date_candidates = ?,
             updated_at = ?, organization_id = ?, owner_user_id = ?, cloud_sync_status = ?
            WHERE id = ?`,
          [
            ...receiptParams(input),
            now,
            ownership.organizationId,
            ownership.ownerUserId,
            ownership.cloudSyncStatus ?? (ownership.ownerUserId ? 'pending' : 'local_only'),
            id,
          ],
        )
      : await db.runAsync(
          `UPDATE receipts SET merchant = ?, purchase_date = ?, currency = ?, subtotal_minor = ?, discount_minor = ?, voucher_minor = ?, vat_minor = ?,
             total_minor = ?, vat_status = ?, vat_treatment = ?, image_uri = ?, voucher_image_uri = ?, raw_text = ?, source = ?, note = ?,
             field_sources = ?, date_candidates = ?,
             updated_at = ?, cloud_sync_status = CASE WHEN owner_user_id IS NULL THEN cloud_sync_status ELSE 'pending' END
            WHERE id = ?`,
          [...receiptParams(input), now, id],
        );
    if (res.changes === 0) throw new Error('Receipt not found');
    await writeChildren(db, id, input.vatLines);
  });
}

export async function getReceipt(db: Db, id: string): Promise<Receipt | null> {
  const row = await db.getFirstAsync<ReceiptRow>('SELECT * FROM receipts WHERE id = ?', [id]);
  if (!row) return null;
  const vat = await db.getAllAsync<VatRow>('SELECT * FROM vat_lines WHERE receipt_id = ? ORDER BY position', [id]);
  return {
    ...rowToSummary(row),
    ownerUserId: row.owner_user_id,
    cloudSyncStatus: row.cloud_sync_status,
    rawText: row.raw_text,
    vatLines: vat.map((v) => ({
      code: v.code,
      rateBp: v.rate_bp,
      net: v.net_minor,
      vat: v.vat_minor,
      gross: v.gross_minor,
      source: v.source,
      ...(v.rate_source ? { rateSource: v.rate_source } : {}),
    })),
  };
}

export interface ListFilter {
  search?: string;
  from?: string | null;
  to?: string | null;
  limit?: number;
  organizationId?: string | null;
  ownerUserId?: string | null;
}

/** Effective date: printed purchase date, or the save date when none was found. */
const EFFECTIVE_DATE = `COALESCE(r.purchase_date, substr(r.created_at, 1, 10))`;

export async function listReceipts(db: Db, filter: ListFilter = {}): Promise<ReceiptSummary[]> {
  const where: string[] = [];
  const params: SqlParam[] = [];
  if (filter.search?.trim()) {
    const q = `%${filter.search.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    where.push(`(r.merchant LIKE ? ESCAPE '\\' OR r.note LIKE ? ESCAPE '\\')`);
    params.push(q, q);
  }
  if (filter.from) {
    where.push(`${EFFECTIVE_DATE} >= ?`);
    params.push(filter.from);
  }
  if (filter.to) {
    where.push(`${EFFECTIVE_DATE} <= ?`);
    params.push(filter.to);
  }
  if (filter.organizationId !== undefined) {
    if (filter.organizationId === null) {
      where.push('r.organization_id IS NULL');
    } else {
      where.push('r.organization_id = ?');
      params.push(filter.organizationId);
    }
  } else if (filter.ownerUserId === undefined) {
    where.push(`r.organization_id IS NULL`);
  }
  if (filter.ownerUserId !== undefined) {
    if (filter.ownerUserId === null) {
      where.push('r.owner_user_id IS NULL');
    } else {
      where.push('r.owner_user_id = ?');
      params.push(filter.ownerUserId);
    }
  }
  const sql = `SELECT r.*
    FROM receipts r ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY ${EFFECTIVE_DATE} DESC, r.created_at DESC
    ${filter.limit ? `LIMIT ${Math.max(1, Math.floor(filter.limit))}` : ''}`;
  const rows = await db.getAllAsync<ReceiptRow>(sql, params);
  return rows.map(rowToSummary);
}

export async function deleteReceipt(db: Db, id: string): Promise<{ imageUri: string | null; voucherImageUri: string | null } | null> {
  const row = await db.getFirstAsync<{
    image_uri: string | null;
    voucher_image_uri: string | null;
    owner_user_id: string | null;
    cloud_sync_status: 'local_only' | 'pending' | 'synced';
  }>('SELECT image_uri, voucher_image_uri, owner_user_id, cloud_sync_status FROM receipts WHERE id = ?', [id]);
  if (!row) return null;
  await db.withTransactionAsync(async () => {
    if (row.owner_user_id && row.cloud_sync_status !== 'local_only') {
      await db.runAsync(
        'INSERT OR REPLACE INTO receipt_sync_deletions (receipt_id, owner_user_id) VALUES (?, ?)',
        [id, row.owner_user_id],
      );
    }
    await db.runAsync('DELETE FROM receipt_items WHERE receipt_id = ?', [id]);
    await db.runAsync('DELETE FROM vat_lines WHERE receipt_id = ?', [id]);
    await db.runAsync('DELETE FROM receipts WHERE id = ?', [id]);
  });
  return { imageUri: row.image_uri, voucherImageUri: row.voucher_image_uri };
}

export async function assignLocalReceipts(
  db: Db,
  ownerUserId: string,
  organizationId: string | null,
  cloudSyncStatus: 'local_only' | 'pending',
): Promise<number> {
  const result = await db.runAsync(
    `UPDATE receipts
       SET owner_user_id = ?, organization_id = ?, cloud_sync_status = ?
     WHERE owner_user_id IS NULL`,
    [ownerUserId, organizationId, cloudSyncStatus],
  );
  return result.changes;
}

export async function listPendingReceiptIds(db: Db, ownerUserId: string): Promise<string[]> {
  const rows = await db.getAllAsync<{ id: string }>(
    `SELECT id FROM receipts
      WHERE owner_user_id = ? AND cloud_sync_status = 'pending'
      ORDER BY updated_at`,
    [ownerUserId],
  );
  return rows.map(({ id }) => id);
}

export async function markReceiptSynced(db: Db, id: string): Promise<void> {
  await db.runAsync(
    `UPDATE receipts SET cloud_sync_status = 'synced' WHERE id = ?`,
    [id],
  );
}

export async function listPendingReceiptDeletions(db: Db): Promise<{ receiptId: string; ownerUserId: string }[]> {
  const rows = await db.getAllAsync<{ receipt_id: string; owner_user_id: string }>(
    'SELECT receipt_id, owner_user_id FROM receipt_sync_deletions ORDER BY receipt_id',
    [],
  );
  return rows.map((row) => ({ receiptId: row.receipt_id, ownerUserId: row.owner_user_id }));
}

export async function clearPendingReceiptDeletion(db: Db, id: string): Promise<void> {
  await db.runAsync('DELETE FROM receipt_sync_deletions WHERE receipt_id = ?', [id]);
}

export async function deleteAllReceipts(db: Db): Promise<void> {
  await db.withTransactionAsync(async () => {
    const cloudReceipts = await db.getAllAsync<{ id: string; owner_user_id: string }>(
      `SELECT id, owner_user_id FROM receipts
        WHERE owner_user_id IS NOT NULL AND cloud_sync_status != 'local_only'`,
      [],
    );
    for (const receipt of cloudReceipts) {
      await db.runAsync(
        'INSERT OR REPLACE INTO receipt_sync_deletions (receipt_id, owner_user_id) VALUES (?, ?)',
        [receipt.id, receipt.owner_user_id],
      );
    }
    await db.runAsync('DELETE FROM receipt_items', []);
    await db.runAsync('DELETE FROM vat_lines', []);
    await db.runAsync('DELETE FROM receipts', []);
  });
}

export async function countReceipts(db: Db, ownerUserId?: string | null): Promise<number> {
  const where = ownerUserId === undefined
    ? ''
    : ownerUserId === null
      ? ' WHERE owner_user_id IS NULL'
      : ' WHERE owner_user_id = ?';
  const row = await db.getFirstAsync<{ n: number }>(
    `SELECT COUNT(*) AS n FROM receipts${where}`,
    ownerUserId !== undefined && ownerUserId !== null ? [ownerUserId] : [],
  );
  return row?.n ?? 0;
}

export async function countUnassignedReceipts(db: Db): Promise<number> {
  const row = await db.getFirstAsync<{ n: number }>(
    'SELECT COUNT(*) AS n FROM receipts WHERE owner_user_id IS NULL',
    [],
  );
  return row?.n ?? 0;
}
