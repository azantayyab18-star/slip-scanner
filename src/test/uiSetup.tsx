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
