/**
 * Runs the real SQL of the data layer against Node's built-in SQLite
 * (node:sqlite), through the same interface expo-sqlite provides on device.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Receipt } from '../../domain/types';
import { nodeDb } from '../../test/nodeDb';
import {
  assignLocalReceipts,
  deleteAllReceipts,
  deleteReceipt,
  getReceipt,
  insertReceipt,
  listPendingReceiptDeletions,
  listReceipts,
  updateReceipt,
  type ReceiptInput,
} from '../receipts';
import { migrate, SCHEMA_VERSION } from '../schema';
import { loadSettings, saveSetting } from '../settings';

const sample = (p: Partial<ReceiptInput> = {}): ReceiptInput => ({
  merchant: 'Freshway Market',
  date: '2026-03-14',
  currency: 'EUR',
  subtotal: null, discount: null,
  vat: 187,
  total: 1228,
  vatStatus: 'printed',
  vatTreatment: 'mixed',
  vatLines: [{ code: 'A', rateBp: 2300, net: 812, vat: 187, gross: 999, source: 'printed' }],
  rawText: 'FRESHWAY MARKET',
  source: 'ocr',
  imageUri: 'file:///receipts/a.jpg',
  note: null,
  ...p,
});

describe('receipt repository', () => {
  let db: ReturnType<typeof nodeDb>;
  beforeEach(async () => {
    db = nodeDb();
    await migrate(db);
  });
  afterEach(() => db.close());

  test('insert and read back, including VAT lines', async () => {
    const id = await insertReceipt(db, sample());
    const r = (await getReceipt(db, id)) as Receipt;
    expect(r).toMatchObject({ merchant: 'Freshway Market', total: 1228, vat: 187, vatStatus: 'printed', currency: 'EUR' });
    expect(r.vatLines[0]).toEqual({ code: 'A', rateBp: 2300, net: 812, vat: 187, gross: 999, source: 'printed' });
  });

  test('preserves the local voucher photo through edits and returns both paths for deletion', async () => {
    const input = sample({ voucher: 90, voucherImageUri: 'file:///receipts/a-voucher.jpg' });
    const id = await insertReceipt(db, input);
    await updateReceipt(db, id, { ...input, voucher: 85 });
    expect(await getReceipt(db, id)).toMatchObject({ voucher: 85, voucherImageUri: input.voucherImageUri });
    expect(await deleteReceipt(db, id)).toEqual({ imageUri: input.imageUri, voucherImageUri: input.voucherImageUri });
  });

  test('persists field provenance and date candidates additively', async () => {
    const sources = {
      merchant: 'printed', date: 'printed', currency: 'printed',
      subtotal: 'calculated', discount: 'unidentified', vat: 'calculated', total: 'printed',
    } as const;
    const id = await insertReceipt(db, sample({
      sources,
      dateCandidates: ['2026-03-14', '2026-03-15'],
      vatLines: [{ code: null, rateBp: 2300, net: 976, vat: 224, gross: 1200, source: 'calculated', rateSource: 'calculated' }],
    }));

    const r = await getReceipt(db, id);
    expect(r?.sources).toEqual(sources);
    expect(r?.dateCandidates).toEqual(['2026-03-14', '2026-03-15']);
    expect(r?.vatLines[0].rateSource).toBe('calculated');

    // Legacy rows (and old app versions) simply have no provenance.
    await db.runAsync('UPDATE receipts SET field_sources = NULL, date_candidates = NULL WHERE id = ?', [id]);
    const legacy = await getReceipt(db, id);
    expect(legacy?.sources).toBeUndefined();
    expect(legacy?.dateCandidates).toBeUndefined();

    // Unreadable JSON must not break loading a receipt.
    await db.runAsync('UPDATE receipts SET field_sources = ? WHERE id = ?', ['not json', id]);
    expect((await getReceipt(db, id))?.sources).toBeUndefined();
  });

  test('null VAT stays null (unknown is not zero)', async () => {
    const id = await insertReceipt(db, sample({ vat: null, vatStatus: 'not_identified', vatLines: [] }));
    const r = await getReceipt(db, id);
    expect(r?.vat).toBeNull();
    expect(r?.vatStatus).toBe('not_identified');
  });

  test('search by merchant and note, filter by date', async () => {
    await insertReceipt(db, sample({ merchant: 'Tesco', date: '2026-01-05' }));
    await insertReceipt(db, sample({ merchant: 'Lidl', date: '2026-02-05', note: 'Coffee 100%' }));
    expect((await listReceipts(db, { search: 'tes' })).map((r) => r.merchant)).toEqual(['Tesco']);
    expect((await listReceipts(db, { search: 'coffee' })).map((r) => r.merchant)).toEqual(['Lidl']);
    expect(await listReceipts(db, { search: '_' })).toHaveLength(0); // LIKE wildcards are matched literally
    expect((await listReceipts(db, { search: '100%' })).map((r) => r.merchant)).toEqual(['Lidl']);
    expect((await listReceipts(db, { from: '2026-02-01', to: '2026-02-28' })).map((r) => r.merchant)).toEqual(['Lidl']);
    const all = await listReceipts(db);
    expect(all.map((r) => r.merchant)).toEqual(['Lidl', 'Tesco']);
  });

  test('update replaces VAT children', async () => {
    const id = await insertReceipt(db, sample());
    await updateReceipt(db, id, sample({ merchant: 'Edited', vatLines: [], vat: null, vatStatus: 'not_identified' }));
    const r = await getReceipt(db, id);
    expect(r?.merchant).toBe('Edited');
    expect(r?.vatLines).toEqual([]);
    await expect(updateReceipt(db, 'missing', sample())).rejects.toThrow('Receipt not found');
  });

  test('delete removes the receipt and its children', async () => {
    const id = await insertReceipt(db, sample());
    expect(await deleteReceipt(db, id)).toEqual({ imageUri: 'file:///receipts/a.jpg', voucherImageUri: null });
    expect(await getReceipt(db, id)).toBeNull();
    const orphans = await db.getFirstAsync<{ n: number }>('SELECT COUNT(*) AS n FROM receipt_items', []);
    expect(orphans?.n).toBe(0);
    expect(await deleteReceipt(db, id)).toBeNull();
  });

  test('delete all', async () => {
    await insertReceipt(db, sample());
    await insertReceipt(db, sample());
    await deleteAllReceipts(db);
    expect(await listReceipts(db)).toEqual([]);
  });

  test('receipt ownership scopes local lists and migration does not reassign another account', async () => {
    const mine = await insertReceipt(db, sample({ merchant: 'Mine' }), undefined, undefined, {
      ownerUserId: 'user-a',
      organizationId: null,
    });
    await insertReceipt(db, sample({ merchant: 'Other user' }), undefined, undefined, {
      ownerUserId: 'user-b',
      organizationId: null,
      cloudSyncStatus: 'synced',
    });
    await db.runAsync(
      'INSERT INTO organizations (id, name, owner_id, created_at) VALUES (?, ?, ?, ?)',
      ['org-a', 'Org A', 'user-a', '2026-03-14T10:00:00.000Z'],
    );
    await insertReceipt(db, sample({ merchant: 'Org receipt' }), undefined, undefined, {
      ownerUserId: 'user-a',
      organizationId: 'org-a',
      cloudSyncStatus: 'synced',
    });
    await insertReceipt(db, sample({ merchant: 'Unassigned' }));

    expect((await listReceipts(db, { ownerUserId: 'user-a' })).map((receipt) => receipt.merchant).sort()).toEqual(['Mine', 'Org receipt']);
    expect((await listReceipts(db, { ownerUserId: null })).map((receipt) => receipt.merchant)).toEqual(['Unassigned']);
    expect(await assignLocalReceipts(db, 'user-a', null, 'pending')).toBe(1);
    expect((await getReceipt(db, mine))?.cloudSyncStatus).toBe('pending');
    expect((await listReceipts(db, { ownerUserId: 'user-b' })).map((receipt) => receipt.merchant)).toEqual(['Other user']);
  });

  test('deleting a synced receipt queues its cloud deletion', async () => {
    const id = await insertReceipt(db, sample(), undefined, undefined, {
      ownerUserId: 'user-a',
      organizationId: null,
      cloudSyncStatus: 'synced',
    });

    await deleteReceipt(db, id);

    expect(await listPendingReceiptDeletions(db)).toEqual([{ receiptId: id, ownerUserId: 'user-a' }]);
  });

  test('settings persist with defaults', async () => {
    expect((await loadSettings(db)).currency).toBe('EUR');
    await saveSetting(db, 'currency', 'GBP');
    await saveSetting(db, 'onboardingComplete', true);
    const s = await loadSettings(db);
    expect(s.currency).toBe('GBP');
    expect(s.onboardingComplete).toBe(true);
  });

  test('data survives reopening the database file', async () => {
    const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'receiptly-')), 'test.db');
    const a = nodeDb(file);
    await migrate(a);
    const id = await insertReceipt(a, sample());
    a.close();
    const b = nodeDb(file);
    await migrate(b); // idempotent
    expect((await getReceipt(b, id))?.merchant).toBe('Freshway Market');
    b.close();
    fs.rmSync(path.dirname(file), { recursive: true, force: true });
  });
});

describe('migrations', () => {
  test('upgrading a version-1 database keeps receipts through the current schema', async () => {
    const old = nodeDb();
    // Recreate the original v1 schema with one receipt in it.
    old.raw.exec(`CREATE TABLE receipts (id TEXT PRIMARY KEY NOT NULL, merchant TEXT, purchase_date TEXT, currency TEXT NOT NULL,
      subtotal_minor INTEGER, vat_minor INTEGER, total_minor INTEGER NOT NULL, vat_status TEXT NOT NULL,
      vat_treatment TEXT NOT NULL DEFAULT 'unknown', image_uri TEXT, raw_text TEXT NOT NULL DEFAULT '', source TEXT NOT NULL,
      note TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
      INSERT INTO receipts VALUES ('r1','Lidl','2010-10-23','EUR',NULL,108,1536,'printed','mixed',NULL,'','ocr',NULL,'2026-10-24T00:00:00Z','2026-10-24T00:00:00Z');
      CREATE TABLE receipt_items (id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_id TEXT NOT NULL, position INTEGER NOT NULL,
        description TEXT NOT NULL, quantity REAL, unit_price_minor INTEGER, amount_minor INTEGER NOT NULL, vat_code TEXT);
      CREATE TABLE vat_lines (id INTEGER PRIMARY KEY AUTOINCREMENT, receipt_id TEXT NOT NULL, position INTEGER NOT NULL, code TEXT,
        rate_bp INTEGER, net_minor INTEGER, vat_minor INTEGER, gross_minor INTEGER, source TEXT NOT NULL);
      PRAGMA user_version = 1;`);
    await migrate(old);
    const r = await getReceipt(old, 'r1');
    expect(r).toMatchObject({ merchant: 'Lidl', total: 1536, vat: 108, discount: null });
    const v = await old.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
    expect(v?.user_version).toBe(SCHEMA_VERSION);
    old.close();
  });
});
