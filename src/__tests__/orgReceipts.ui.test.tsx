import { fireEvent, renderRouter, screen } from 'expo-router/testing-library';
import { supabase } from '@/services/supabase';
import { markOnboarded } from '@/test/ui';

interface TableData {
  membership: { organization_id: string; role: 'admin' | 'member' } | null;
  organization: { name: string } | null;
  members: Record<string, unknown>[];
  receipts: Record<string, unknown>[];
}

function installOrganizationSupabase(tables: TableData) {
  const client = supabase as unknown as { from: jest.Mock };
  client.from.mockImplementation((table: string) => {
    const chain = {
      select() { return chain; },
      eq() { return chain; },
      is() { return chain; },
      order() { return chain; },
      maybeSingle() {
        return Promise.resolve({
          data: table === 'organization_members' ? tables.membership : null,
          error: null,
        });
      },
      single() {
        return Promise.resolve({
          data: table === 'organizations' ? tables.organization : null,
          error: null,
        });
      },
      upsert() { return Promise.resolve({ error: null }); },
      delete() { return chain; },
      then(onfulfilled: (value: { data: unknown[]; error: null }) => unknown) {
        const data = table === 'organization_members'
          ? tables.members
          : table === 'receipt_records'
            ? tables.receipts
            : [];
        return Promise.resolve({ data, error: null }).then(onfulfilled);
      },
    };
    return chain;
  });
}

const sharedReceipt = (
  id: string,
  ownerId: string,
  ownerEmail: string,
  merchant: string,
  total: number,
  vat: number | null,
  vatStatus: string,
  date: string,
) => ({
  id,
  owner_id: ownerId,
  owner_email: ownerEmail,
  organization_id: 'org-1',
  created_at: `${date}T10:00:00.000Z`,
  updated_at: `${date}T10:00:00.000Z`,
  payload: {
    merchant,
    date,
    currency: 'EUR',
    subtotal: null,
    discount: null,
    vat,
    total,
    vatStatus,
    vatTreatment: 'standard',
    items: [],
    vatLines: [],
    source: 'manual',
    note: null,
    createdAt: `${date}T10:00:00.000Z`,
    updatedAt: `${date}T10:00:00.000Z`,
  },
});

test('team receipts lists member names and reveals email and slips with VAT on expand', async () => {
  await markOnboarded();
  installOrganizationSupabase({
    membership: { organization_id: 'org-1', role: 'admin' },
    organization: { name: 'Acme Ltd' },
    members: [
      {
        user_id: 'admin-1',
        email: 'alice@example.test',
        display_name: 'Alice Admin',
        role: 'admin',
        joined_at: '2026-01-01T00:00:00.000Z',
      },
      {
        user_id: 'member-1',
        email: 'bob@example.test',
        display_name: 'Bob Builder',
        role: 'member',
        joined_at: '2026-01-02T00:00:00.000Z',
      },
    ],
    receipts: [
      sharedReceipt('r1', 'member-1', 'bob@example.test', 'Corner Shop', 1234, 234, 'printed', '2026-03-14'),
      sharedReceipt('r2', 'member-1', 'bob@example.test', 'Night Market', 800, null, 'not_identified', '2026-03-15'),
    ],
  });

  await renderRouter('./src/app', { initialUrl: '/org-receipts' });

  expect(await screen.findByText('Alice Admin')).toBeOnTheScreen();
  expect(screen.getByText('Bob Builder')).toBeOnTheScreen();
  expect(screen.queryByText('bob@example.test')).toBeNull();
  expect(screen.queryByText('Corner Shop')).toBeNull();
  expect(screen.queryByText('€12.34')).toBeNull();

  await fireEvent.press(screen.getByText('Bob Builder'));

  expect(await screen.findByText('bob@example.test')).toBeOnTheScreen();
  expect(screen.getByText('Corner Shop')).toBeOnTheScreen();
  expect(screen.getByText('€12.34')).toBeOnTheScreen();
  expect(screen.getByText('€2.34')).toBeOnTheScreen();
  expect(screen.getByText('VAT printed')).toBeOnTheScreen();
  expect(screen.getByText('Night Market')).toBeOnTheScreen();
  expect(screen.getByText('€8.00')).toBeOnTheScreen();
  expect(screen.getAllByText('VAT not identified').length).toBeGreaterThan(0);
});
