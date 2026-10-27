/**
 * Test-only adapter: exposes Node's built-in SQLite (node:sqlite) through the
 * same async interface the app uses from expo-sqlite, so tests run the real SQL.
 */
import { DatabaseSync } from 'node:sqlite';
import type { Db, SqlParam } from '../db/schema';

export type TestDb = Db & { close(): void; raw: DatabaseSync };

export function nodeDb(file = ':memory:'): TestDb {
  const raw = new DatabaseSync(file);
  return {
    raw,
    async execAsync(sql) {
      raw.exec(sql);
    },
    async runAsync(sql, params: SqlParam[] = []) {
      const r = raw.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    async getAllAsync<T>(sql: string, params: SqlParam[] = []) {
      return raw.prepare(sql).all(...params) as T[];
    },
    async getFirstAsync<T>(sql: string, params: SqlParam[] = []) {
      return (raw.prepare(sql).get(...params) as T | undefined) ?? null;
    },
    async withTransactionAsync(task) {
      raw.exec('BEGIN');
      try {
        await task();
        raw.exec('COMMIT');
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      }
    },
    close: () => raw.close(),
  };
}
