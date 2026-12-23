/** Minimal subset of expo-sqlite's SQLiteDatabase that the data layer depends on. */
export interface Db {
  execAsync(source: string): Promise<void>;
  runAsync(source: string, params: SqlParam[]): Promise<{ changes: number; lastInsertRowId: number }>;
  getAllAsync<T>(source: string, params: SqlParam[]): Promise<T[]>;
  getFirstAsync<T>(source: string, params: SqlParam[]): Promise<T | null>;
  withTransactionAsync(task: () => Promise<void>): Promise<void>;
}

export type SqlParam = string | number | null;

export const SCHEMA_VERSION = 8;

/** Forward-only, additive migrations keyed by PRAGMA user_version. Never drops data. */
const MIGRATIONS: Record<number, string> = {
  1: `
    CREATE TABLE IF NOT EXISTS receipts (
      id TEXT PRIMARY KEY NOT NULL,
      merchant TEXT,
      purchase_date TEXT,
      currency TEXT NOT NULL,
      subtotal_minor INTEGER,
      vat_minor INTEGER,
      total_minor INTEGER NOT NULL,
      vat_status TEXT NOT NULL,
      vat_treatment TEXT NOT NULL DEFAULT 'unknown',
      image_uri TEXT,
      raw_text TEXT NOT NULL DEFAULT '',
      source TEXT NOT NULL,
      note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_receipts_date ON receipts (purchase_date);
    CREATE TABLE IF NOT EXISTS receipt_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_id TEXT NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      description TEXT NOT NULL,
      quantity REAL,
      unit_price_minor INTEGER,
      amount_minor INTEGER NOT NULL,
      vat_code TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_items_receipt ON receipt_items (receipt_id);
    CREATE TABLE IF NOT EXISTS vat_lines (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_id TEXT NOT NULL REFERENCES receipts(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      code TEXT,
      rate_bp INTEGER,
      net_minor INTEGER,
      vat_minor INTEGER,
      gross_minor INTEGER,
      source TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_vat_receipt ON vat_lines (receipt_id);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY NOT NULL,
      value TEXT NOT NULL
    );
  `,
  2: `ALTER TABLE receipts ADD COLUMN discount_minor INTEGER;`,
  3: `
    CREATE TABLE IF NOT EXISTS organizations (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL,
      owner_id TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS organization_members (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      organization_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'member',
      joined_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_members_org ON organization_members (organization_id);
    CREATE INDEX IF NOT EXISTS idx_members_user ON organization_members (user_id);
  `,
  4: `ALTER TABLE receipts ADD COLUMN organization_id TEXT REFERENCES organizations(id) ON DELETE SET NULL;`,
  5: `
    ALTER TABLE receipts ADD COLUMN owner_user_id TEXT;
    ALTER TABLE receipts ADD COLUMN cloud_sync_status TEXT NOT NULL DEFAULT 'local_only';
    CREATE TABLE IF NOT EXISTS receipt_sync_deletions (
      receipt_id TEXT PRIMARY KEY NOT NULL,
      owner_user_id TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_receipts_owner ON receipts (owner_user_id, purchase_date);
  `,
  // Provenance is additive: old rows simply have no recorded source and are
  // treated as printed on load, which matches how they were entered.
  6: `
    ALTER TABLE receipts ADD COLUMN field_sources TEXT;
    ALTER TABLE receipts ADD COLUMN date_candidates TEXT;
    ALTER TABLE vat_lines ADD COLUMN rate_source TEXT;
  `,
  7: `ALTER TABLE receipts ADD COLUMN voucher_minor INTEGER;`,
  8: `ALTER TABLE receipts ADD COLUMN voucher_image_uri TEXT;`,
};

/** Forward-only, additive migrations keyed by PRAGMA user_version. Never drops data. */
export async function migrate(db: Db): Promise<void> {
  await db.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const row = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version', []);
  let current = row?.user_version ?? 0;
  while (current < SCHEMA_VERSION) {
    const next = current + 1;
    await db.execAsync(MIGRATIONS[next]);
    await db.execAsync(`PRAGMA user_version = ${next}`);
    current = next;
  }
}