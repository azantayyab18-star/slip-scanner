import type { TestDb } from './nodeDb';

/** Shared database instance for UI tests (read by the expo-sqlite mock). */
let current: TestDb | null = null;

export function setTestDb(db: TestDb | null) {
  current = db;
}

export function getTestDb(): TestDb {
  if (!current) throw new Error('Test database not initialised');
  return current;
}
