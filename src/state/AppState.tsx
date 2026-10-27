import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { REGIONS } from '@/config/app';
import { formatMoney } from '@/domain/money';
import { DEFAULT_SETTINGS, loadSettings, saveSetting, type AppSettings } from '@/db/settings';
import type { Db } from '@/db/schema';

interface AppState {
  db: Db;
  settings: AppSettings;
  settingsLoaded: boolean;
  updateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
  /** Incremented after any receipt write so screens refetch. */
  dataVersion: number;
  notifyDataChanged: () => void;
  locale: string;
}

const Ctx = createContext<AppState | null>(null);

export function AppStateProvider({ children }: { children: ReactNode }) {
  const db = useSQLiteContext() as unknown as Db;
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setLoaded] = useState(false);
  const [dataVersion, setVersion] = useState(0);

  useEffect(() => {
    let alive = true;
    loadSettings(db)
      .then((s) => alive && setSettings(s))
      .catch((e) => console.warn('Failed to load settings', e))
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [db]);

  const updateSetting = useCallback(
    async <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      setSettings((s) => ({ ...s, [key]: value }));
      await saveSetting(db, key, value);
    },
    [db],
  );

  const notifyDataChanged = useCallback(() => setVersion((v) => v + 1), []);
  const locale = REGIONS.find((r) => r.code === settings.region)?.locale ?? 'en-IE';

  const value = useMemo(
    () => ({ db, settings, settingsLoaded, updateSetting, dataVersion, notifyDataChanged, locale }),
    [db, settings, settingsLoaded, updateSetting, dataVersion, notifyDataChanged, locale],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useApp must be used inside AppStateProvider');
  return v;
}

export function useMoney() {
  const { locale } = useApp();
  return useCallback((value: number, currency: string) => formatMoney(value, currency, locale), [locale]);
}
