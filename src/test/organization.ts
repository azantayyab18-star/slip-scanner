import { supabase } from '@/services/supabase';

export interface OrganizationTableData {
  membership: { organization_id: string; role: 'admin' | 'member' } | null;
  organization: { name: string } | null;
  members: Record<string, unknown>[];
  receipts: Record<string, unknown>[];
}

export function installOrganizationSupabase(tables: OrganizationTableData) {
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
