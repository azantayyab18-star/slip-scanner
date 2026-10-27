import { APP_CONFIG, DEFAULT_AI_BACKEND, type SupportedCurrency, type SupportedRegion } from '../config/app';
import type { Db } from './schema';

export interface AppSettings {
  currency: SupportedCurrency;
  region: SupportedRegion;
  onboardingComplete: boolean;
  aiEnabled: boolean;
  /** Base URL of the user's own AI backend (see server/README). Never an API key. */
  aiBackendUrl: string;
  /** Optional shared token for the user's own backend (not a Gemini key). */
  aiToken: string;
}

export const DEFAULT_SETTINGS: AppSettings = {
  currency: APP_CONFIG.defaultCurrency,
  region: APP_CONFIG.defaultRegion,
  onboardingComplete: false,
  aiEnabled: !!DEFAULT_AI_BACKEND.url,
  aiBackendUrl: DEFAULT_AI_BACKEND.url,
  aiToken: DEFAULT_AI_BACKEND.token,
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
