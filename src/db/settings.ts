import { APP_CONFIG, type SupportedCurrency, type SupportedRegion } from '../config/app';
import type { Db } from './schema';

export interface AppSettings {
  currency: SupportedCurrency;
  region: SupportedRegion;
  onboardingComplete: boolean;
  /** Whether unclear scans may use the built-in AI backend (see AI_BACKEND). */
  aiEnabled: boolean;
  /** User identifier for organization membership tracking. */
  userId: string;
  /** Current organisation the user belongs to (null for individual mode). */
  currentOrganizationId: string | null;
  /** User's role in the organisation: 'admin' or 'member'. */
  organizationRole: 'admin' | 'member' | null;
  /** Consent state for uploading structured fields from receipts saved before sign-in. */
  receiptSyncConsent: 'pending' | 'accepted' | 'declined';
}

export const DEFAULT_SETTINGS: AppSettings = {
  currency: APP_CONFIG.defaultCurrency,
  region: APP_CONFIG.defaultRegion,
  onboardingComplete: false,
  /** Whether unclear scans may use the built-in AI backend (see AI_BACKEND). */
  aiEnabled: true,
  /** User identifier for organization membership tracking. */
  userId: '',
  /** Current organisation the user belongs to (null for individual mode). */
  currentOrganizationId: null,
  /** User's role in the organisation: 'admin' or 'member'. */
  organizationRole: 'member',
  receiptSyncConsent: 'pending',
};

export async function loadSettings(db: Db): Promise<AppSettings> {
  const rows = await db.getAllAsync<{ key: string; value: string }>('SELECT key, value FROM settings', []);
  const out: AppSettings = { ...DEFAULT_SETTINGS };
  for (const { key, value } of rows) {
    if (!(key in DEFAULT_SETTINGS)) continue;
    try {
      (out as unknown as Record<string, unknown>)[key] = JSON.parse(value);
    } catch {
      // Ignore corrupt values and keep the default.
    }
  }
  return out;
}

export async function saveSetting<K extends keyof AppSettings>(db: Db, key: K, value: AppSettings[K]): Promise<void> {
  await db.runAsync(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, JSON.stringify(value)],
  );
}
