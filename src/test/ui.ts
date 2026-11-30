import { getTestDb } from './dbHolder';
import { saveSetting } from '@/db/settings';
import { insertReceipt, type ReceiptInput } from '@/db/receipts';
import type { Db } from '@/db/schema';

export const testDb = () => getTestDb();
export const markOnboarded = () => saveSetting(getTestDb(), 'onboardingComplete', true);
export const insertTestReceipt = (db: Db, input: ReceiptInput) =>
  insertReceipt(db, input, undefined, undefined, {
    ownerUserId: 'test-user',
    organizationId: null,
    cloudSyncStatus: 'local_only',
  });
