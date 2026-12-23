import AsyncStorage from '@react-native-async-storage/async-storage';
import 'react-native-url-polyfill/auto';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { CloudReceiptPayload } from '@/domain/cloudReceipt';

export interface Database {
  public: {
    Tables: {
      organizations: {
        Row: { id: string; name: string; created_by: string; created_at: string };
        Insert: { id?: string; name: string; created_by?: string; created_at?: string };
        Update: { name?: string };
        Relationships: [];
      };
      organization_members: {
        Row: { organization_id: string; user_id: string; email: string; display_name: string | null; role: 'admin' | 'member'; joined_at: string };
        Insert: { organization_id: string; user_id: string; email: string; display_name?: string | null; role?: 'admin' | 'member'; joined_at?: string };
        Update: { display_name?: string | null; role?: 'admin' | 'member' };
        Relationships: [];
      };
      organization_invitations: {
        Row: {
          id: string;
          organization_id: string;
          email: string;
          display_name: string | null;
          invited_by: string;
          created_at: string;
          expires_at: string;
          accepted_at: string | null;
        };
        Insert: {
          id?: string;
          organization_id: string;
          email: string;
          display_name?: string | null;
          invited_by: string;
          created_at?: string;
          expires_at?: string;
          accepted_at?: string | null;
        };
        Update: { display_name?: string | null; accepted_at?: string | null };
        Relationships: [];
      };
      receipt_records: {
        Row: {
          id: string;
          owner_id: string;
          owner_email: string;
          organization_id: string | null;
          payload: CloudReceiptPayload;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id: string;
          owner_id: string;
          owner_email: string;
          organization_id: string | null;
          payload: CloudReceiptPayload;
          created_at: string;
          updated_at: string;
        };
        Update: {
          owner_email?: string;
          organization_id?: string | null;
          payload?: CloudReceiptPayload;
          updated_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      create_organization: { Args: { org_name: string }; Returns: string };
      accept_pending_organization_invitation: { Args: Record<string, never>; Returns: string | null };
      remove_organization_member: { Args: { target_org: string; target_user_id: string }; Returns: undefined };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

export const supabase: SupabaseClient<Database> | null = supabaseUrl && supabaseKey
  ? createClient<Database>(supabaseUrl, supabaseKey, {
      auth: {
        flowType: 'pkce',
        storage: AsyncStorage,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

export const supabaseConfigured = supabase !== null;

export function requireSupabase(): SupabaseClient<Database> {
  if (!supabase) {
    throw new Error('Accounts are not configured. Add the Supabase project URL and publishable key to the app environment.');
  }
  return supabase;
}

// Keep the temporary session out of AppState until the password is saved.
// A rejected password can then be retried without redeeming the link twice.
export function createInviteRedemption(email: string, token: string) {
  if (!supabaseUrl || !supabaseKey) throw new Error('Accounts are not configured.');
  const { auth } = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: 'invite' },
  });
  let verified = false;
  return async (password: string) => {
    if (!verified) {
      const { data, error } = await auth.verifyOtp({ type: 'invite', token_hash: token });
      if (error || !data.session || data.user?.email?.toLowerCase() !== email) {
        throw new Error('This invitation is invalid or expired. Ask your admin for a new invitation.');
      }
      verified = true;
    }
    const { error } = await auth.updateUser({ password });
    if (error) throw error;
    const { data } = await auth.getSession();
    if (!data.session) throw new Error('Password saved. Sign in with your new password.');
    const result = await requireSupabase().auth.setSession(data.session);
    if (result.error) throw new Error('Password saved. Sign in with your new password.');
  };
}
