import type { Session } from '@supabase/supabase-js';
import { toCloudReceiptPayload, type CloudReceiptPayload } from '@/domain/cloudReceipt';
import {
  clearPendingReceiptDeletion,
  getReceipt,
  insertReceipt,
  listPendingReceiptDeletions,
  listPendingReceiptIds,
  markReceiptSynced,
  updateReceipt,
  type ReceiptInput,
} from '@/db/receipts';
import type { Db } from '@/db/schema';
import { requireSupabase } from './supabase';

export interface SharedReceipt {
  id: string;
  ownerId: string;
  ownerEmail: string;
  organizationId: string | null;
  createdAt: string;
  updatedAt: string;
  payload: CloudReceiptPayload;
}

export interface OrganizationMember {
  userId: string;
  email: string;
  displayName: string | null;
  role: 'admin' | 'member';
}

export interface ReceiptSyncResult {
  uploaded: number;
  downloaded: number;
  deleted: number;
}

export async function syncPendingReceiptChanges(db: Db, session: Session): Promise<ReceiptSyncResult> {
  const client = requireSupabase();
  const ownerEmail = session.user.email?.toLowerCase();
  if (!ownerEmail) throw new Error('Your account does not have an email address available for receipt sync.');
  const result: ReceiptSyncResult = { uploaded: 0, downloaded: 0, deleted: 0 };
  const deletions = await listPendingReceiptDeletions(db);
  for (const deletion of deletions) {
    if (deletion.ownerUserId !== session.user.id) continue;
    const { error } = await client
      .from('receipt_records')
      .delete()
      .eq('id', deletion.receiptId)
      .eq('owner_id', session.user.id);
    if (error) throw error;
    await clearPendingReceiptDeletion(db, deletion.receiptId);
    result.deleted += 1;
  }

  const pendingIds = await listPendingReceiptIds(db, session.user.id);
  for (const id of pendingIds) {
    const receipt = await getReceipt(db, id);
    if (!receipt || receipt.ownerUserId !== session.user.id) continue;
    const { error } = await client.from('receipt_records').upsert({
      id: receipt.id,
      owner_id: session.user.id,
      owner_email: ownerEmail,
      organization_id: receipt.organizationId ?? null,
      payload: toCloudReceiptPayload(receipt),
      created_at: receipt.createdAt,
      updated_at: receipt.updatedAt,
    });
    if (error) throw error;
    await markReceiptSynced(db, receipt.id);
    result.uploaded += 1;
  }

  const { data: remoteReceipts, error: downloadError } = await client
    .from('receipt_records')
    .select('id, owner_id, owner_email, organization_id, payload, created_at, updated_at')
    .eq('owner_id', session.user.id)
    .order('updated_at', { ascending: false });
  if (downloadError) throw downloadError;

  for (const remote of remoteReceipts) {
    const existing = await getReceipt(db, remote.id);
    if (existing && new Date(existing.updatedAt).getTime() >= new Date(remote.updated_at).getTime()) continue;

    let localOrganizationId = remote.organization_id;
    if (localOrganizationId) {
      const localOrganization = await db.getFirstAsync<{ id: string }>(
        'SELECT id FROM organizations WHERE id = ?',
        [localOrganizationId],
      );
      if (!localOrganization) localOrganizationId = null;
    }

    const input: ReceiptInput = {
      ...remote.payload,
      imageUri: existing?.imageUri ?? null,
      voucherImageUri: existing?.voucherImageUri ?? null,
      rawText: existing?.rawText ?? '',
    };
    const ownership = {
      ownerUserId: session.user.id,
      organizationId: localOrganizationId,
      cloudSyncStatus: 'synced' as const,
    };
    if (existing) {
      await updateReceipt(db, remote.id, input, remote.updated_at, ownership);
    } else {
      await insertReceipt(db, input, remote.id, remote.created_at, ownership);
    }
    result.downloaded += 1;
  }

  return result;
}

export async function listSharedReceipts(organizationId: string): Promise<SharedReceipt[]> {
  const { data, error } = await requireSupabase()
    .from('receipt_records')
    .select('id, owner_id, owner_email, organization_id, payload, created_at, updated_at')
    .eq('organization_id', organizationId)
    .order('created_at', { ascending: false });
  if (error) throw error;
  return data.map((record) => ({
    id: record.id,
    ownerId: record.owner_id,
    ownerEmail: record.owner_email,
    organizationId: record.organization_id,
    createdAt: record.created_at,
    updatedAt: record.updated_at,
    payload: record.payload,
  }));
}

export async function listOrganizationMembers(organizationId: string): Promise<OrganizationMember[]> {
  const { data, error } = await requireSupabase()
    .from('organization_members')
    .select('user_id, email, display_name, role')
    .eq('organization_id', organizationId)
    .order('joined_at', { ascending: true });
  if (error) throw error;
  return data.map((member) => ({
    userId: member.user_id,
    email: member.email,
    displayName: member.display_name,
    role: member.role,
  }));
}
