/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories cannot use import statements */
/**
 * Setup for UI integration tests (jest "ui" project). Only native modules are
 * mocked; the router, screens, parser, validation and SQL are real. Each UI
 * scenario lives in its own file because expo-router keeps module-level
 * navigation state that does not reset between tests in one file.
 */
import { act, cleanup, configure } from 'expo-router/testing-library';
import { AccessibilityInfo, Alert } from 'react-native';
import { migrate } from '@/db/schema';
import { saveSetting } from '@/db/settings';
import { setTestDb } from './dbHolder';
import { nodeDb, type TestDb } from './nodeDb';

jest.mock('expo-sqlite', () => {
  const React = require('react');
  const { getTestDb } = require('@/test/dbHolder');
  const Ctx = React.createContext(null);
  function SQLiteProvider({ children, onInit }: { children: unknown; onInit?: (db: unknown) => Promise<void> }) {
    const [ready, setReady] = React.useState(false);
    React.useEffect(() => {
      Promise.resolve(onInit?.(getTestDb())).then(() => setReady(true));
    }, [onInit]);
    return ready ? React.createElement(Ctx.Provider, { value: getTestDb() }, children) : null;
  }
  return { SQLiteProvider, useSQLiteContext: () => React.useContext(Ctx) };
});

jest.mock('@react-native-async-storage/async-storage', () =>
  require('@react-native-async-storage/async-storage/jest/async-storage-mock'),
);

jest.mock('@/services/supabase', () => {
  class TestQuery {
    select() { return this; }
    eq() { return this; }
    is() { return this; }
    order() { return this; }
    maybeSingle() { return Promise.resolve({ data: null, error: null }); }
    single() { return Promise.resolve({ data: null, error: null }); }
    upsert() { return Promise.resolve({ error: null }); }
    delete() { return this; }
    then(onfulfilled: (value: { data: unknown[]; error: null }) => unknown) {
      return Promise.resolve({ data: [], error: null }).then(onfulfilled);
    }
  }
  const session = {
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: 4_102_444_800,
    user: {
      id: 'test-user',
      email: 'test@example.com',
      user_metadata: { account_type: 'individual' },
    },
  };
  const query = new TestQuery();
  const client = {
    auth: {
      onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })),
      getSession: jest.fn(async () => ({ data: { session }, error: null })),
      signInWithPassword: jest.fn(async () => ({ data: { session }, error: null })),
      signUp: jest.fn(async () => ({ data: { session }, error: null })),
      resend: jest.fn(async () => ({ error: null })),
      signOut: jest.fn(async () => ({ error: null })),
      exchangeCodeForSession: jest.fn(async () => ({ error: null })),
      verifyOtp: jest.fn(async () => ({ error: null })),
      setSession: jest.fn(async () => ({ error: null })),
    },
    rpc: jest.fn(async () => ({ data: null, error: null })),
    from: jest.fn(() => query),
  };
  return {
    supabaseConfigured: true,
    supabase: client,
    requireSupabase: () => client,
  };
});

jest.mock('@/services/ocr', () => {
  class OcrUnavailableError extends Error {
    constructor() {
      super('ML Kit is not available in this build.');
    }
  }
  return { OcrUnavailableError, isOcrAvailable: () => true, recognizeReceipt: jest.fn() };
});

jest.mock('@/services/images', () => ({
  persistReceiptImage: (uri: string) => uri,
  deleteReceiptImage: jest.fn(),
  deleteAllReceiptImages: jest.fn(),
  imageExists: () => false,
}));

jest.mock('expo-font', () => ({ ...jest.requireActual('expo-font'), useFonts: () => [true, null] }));

// Icon fonts load through expo-asset, which has no asset registry under Jest.
jest.mock('@expo/vector-icons/Ionicons', () => {
  const { Text } = require('react-native');
  return { __esModule: true, default: ({ name }: { name: string }) => <Text>{`icon:${name}`}</Text> };
});

// First renders of the full route tree are slow under Jest.
configure({ asyncUtilTimeout: 8000 });
jest.setTimeout(60000);

let db: TestDb;

beforeEach(async () => {
  db = nodeDb();
  await migrate(db);
  await saveSetting(db, 'receiptSyncConsent', 'accepted');
  setTestDb(db);
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
  // Auto-confirm destructive dialogs.
  jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
    buttons?.find((b) => b.style === 'destructive')?.onPress?.();
  });
});

afterEach(async () => {
  await act(async () => {
    cleanup();
  });
  jest.useRealTimers();
  setTestDb(null);
  db.close();
});
