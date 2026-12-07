import { useSQLiteContext } from 'expo-sqlite';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Linking } from 'react-native';
import * as ExpoLinking from 'expo-linking';
import type { Session } from '@supabase/supabase-js';
import { REGIONS } from '@/config/app';
import { formatMoney } from '@/domain/money';
import { DEFAULT_SETTINGS, loadSettings, saveSetting, type AppSettings } from '@/db/settings';
import type { Db } from '@/db/schema';
import { requireSupabase, supabase } from '@/services/supabase';
import { isSupportedTokenType, parseAuthLink } from '@/services/authLink';
import { syncPendingReceiptChanges } from '@/services/receiptSync';
import { deleteAccount as deleteAccountRequest } from '@/services/accountApi';

interface AppState {
  db: Db;
  settings: AppSettings;
  settingsLoaded: boolean;
  updateSetting: <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => Promise<void>;
  session: Session | null;
  authLoading: boolean;
  authError: string | null;
  syncError: string | null;
  syncReceipts: () => Promise<void>;
  userEmail: string | null;
  accountType: 'individual' | 'organization_admin' | null;
  organizationId: string | null;
  organizationName: string | null;
  organizationRole: 'admin' | 'member' | null;
  organizationLoaded: boolean;
  updateOrganizationContext: (
    orgId: string | null,
    role: 'admin' | 'member' | null,
    name?: string | null,
    ownerUserId?: string,
  ) => Promise<void>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<void>;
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
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState(Boolean(supabase));
  const [authError, setAuthError] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [organizationId, setOrganizationId] = useState<string | null>(null);
  const [organizationName, setOrganizationName] = useState<string | null>(null);
  const [organizationRole, setOrganizationRole] = useState<'admin' | 'member' | null>(null);
  const [organizationLoaded, setOrganizationLoaded] = useState(!supabase);

  const updateSetting = useCallback(
    async <K extends keyof AppSettings>(key: K, value: AppSettings[K]) => {
      setSettings((current) => ({ ...current, [key]: value }));
      await saveSetting(db, key, value);
    },
    [db],
  );

  const updateOrganizationContext = useCallback(
    async (
      orgId: string | null,
      role: 'admin' | 'member' | null,
      name: string | null = null,
      ownerUserId?: string,
    ) => {
      if (orgId && name && ownerUserId) {
        await db.runAsync(
          `INSERT INTO organizations (id, name, owner_id, created_at)
           VALUES (?, ?, ?, ?)
           ON CONFLICT(id) DO UPDATE SET name = excluded.name`,
          [orgId, name, ownerUserId, new Date().toISOString()],
        );
      }
      setOrganizationId(orgId);
      setOrganizationRole(role);
      setOrganizationName(name);
      setSettings((current) => ({ ...current, currentOrganizationId: orgId, organizationRole: role }));
      await Promise.all([
        saveSetting(db, 'currentOrganizationId', orgId),
        saveSetting(db, 'organizationRole', role),
      ]);
    },
    [db],
  );

  const loadOrganization = useCallback(
    async (userId: string) => {
      const client = supabase;
      if (!client) return;

      try {
        const { error: inviteError } = await client.rpc('accept_pending_organization_invitation', {});
        if (inviteError) throw inviteError;

        const { data: membership, error: membershipError } = await client
          .from('organization_members')
          .select('organization_id, role')
          .eq('user_id', userId)
          .maybeSingle();
        if (membershipError) throw membershipError;

        if (!membership) {
          await updateOrganizationContext(null, null);
          await saveSetting(db, 'userId', userId);
          return;
        }

        const { data: organization, error: organizationError } = await client
          .from('organizations')
          .select('name')
          .eq('id', membership.organization_id)
          .single();
        if (organizationError) throw organizationError;
        await updateOrganizationContext(
          membership.organization_id,
          membership.role,
          organization.name,
          userId,
        );
        await saveSetting(db, 'userId', userId);
      } catch (error) {
        setAuthError((error as Error).message || 'Could not load organization access.');
      }
    },
    [db, updateOrganizationContext],
  );

  useEffect(() => {
    let alive = true;
    loadSettings(db)
      .then((loadedSettings) => alive && setSettings(loadedSettings))
      .catch((error) => console.warn('Failed to load settings', error))
      .finally(() => alive && setLoaded(true));
    return () => {
      alive = false;
    };
  }, [db]);

  useEffect(() => {
    if (!settingsLoaded) return;
    if (!supabase) return;

    let alive = true;
    let activeUserId: string | null | undefined;

    const applySession = (nextSession: Session | null) => {
      if (!alive) return;
      const nextUserId = nextSession?.user.id ?? null;
      setSession(nextSession);
      setAuthLoading(false);
      if (activeUserId === nextUserId) return;
      activeUserId = nextUserId;
      setAuthError(null);
      if (nextSession) {
        setOrganizationLoaded(false);
        setOrganizationId(null);
        setOrganizationName(null);
        setOrganizationRole(null);
      } else {
        setOrganizationId(null);
        setOrganizationName(null);
        setOrganizationRole(null);
        setOrganizationLoaded(true);
        void Promise.all([
          saveSetting(db, 'userId', ''),
          updateOrganizationContext(null, null),
        ]).catch((error) => setAuthError((error as Error).message));
      }
    };

    const { data: authListener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      applySession(nextSession);
    });
    void supabase.auth.getSession().then(({ data, error }) => {
      if (error) setAuthError(error.message);
      applySession(data.session);
    }).catch((error: Error) => {
      setAuthError(error.message || 'Could not restore the account session.');
      setAuthLoading(false);
      setOrganizationLoaded(true);
    });

    const handleAuthCallback = async (url: string) => {
      try {
        const link = parseAuthLink(url);
        if (link.kind === 'error') throw new Error(link.message);
        if (link.kind === 'code') {
          const { error } = await requireSupabase().auth.exchangeCodeForSession(link.code);
          if (error) throw error;
          return;
        }
        if (link.kind === 'token_hash') {
          if (isSupportedTokenType(link.type)) {
            const { error } = await requireSupabase().auth.verifyOtp({
              token_hash: link.tokenHash,
              type: link.type,
            });
            if (error) throw error;
          } else {
            throw new Error('The sign-in link has an unsupported verification type.');
          }
          return;
        }
        if (link.kind === 'session_tokens') {
          const { error } = await requireSupabase().auth.setSession({
            access_token: link.accessToken,
            refresh_token: link.refreshToken,
          });
          if (error) throw error;
        }
      } catch (error) {
        setAuthError((error as Error).message || 'Could not complete the sign-in link.');
      }
    };

    const linkSubscription = Linking.addEventListener('url', ({ url }) => {
      void handleAuthCallback(url);
    });
    void Linking.getInitialURL().then((url) => {
      if (url) void handleAuthCallback(url);
    }).catch((error: Error) => {
      setAuthError(error.message || 'Could not read the sign-in link.');
    });

    return () => {
      alive = false;
      authListener.subscription.unsubscribe();
      linkSubscription.remove();
    };
  }, [db, settingsLoaded, updateOrganizationContext]);

  const sessionUserId = session?.user.id ?? null;
  useEffect(() => {
    if (!settingsLoaded || !sessionUserId) return;
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Start the Supabase lookup after the auth callback has returned.
    void loadOrganization(sessionUserId).finally(() => {
      if (active) setOrganizationLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [loadOrganization, sessionUserId, settingsLoaded]);

  const syncReceipts = useCallback(async () => {
    if (!session) throw new Error('Sign in before syncing receipts.');
    try {
      setSyncError(null);
      const result = await syncPendingReceiptChanges(db, session);
      if (result.downloaded) setVersion((version) => version + 1);
    } catch (error) {
      const message = (error as Error).message || 'Could not sync receipts.';
      setSyncError(message);
      throw error;
    }
  }, [db, session]);

  useEffect(() => {
    if (!session || !organizationLoaded || settings.receiptSyncConsent === 'pending') return;
    let alive = true;
    syncPendingReceiptChanges(db, session)
      .then((result) => {
        if (!alive) return;
        if (result.downloaded) setVersion((version) => version + 1);
        setSyncError(null);
      })
      .catch((error: Error) => alive && setSyncError(error.message || 'Could not sync receipts.'));
    return () => {
      alive = false;
    };
  }, [db, session, organizationLoaded, settings.receiptSyncConsent, dataVersion]);

  const signOut = useCallback(async () => {
    const { error } = await requireSupabase().auth.signOut();
    if (error) throw error;
  }, []);

  const deleteAccount = useCallback(async () => {
    await deleteAccountRequest();
    // The auth user is gone, so only the local session can be cleared.
    const { error } = await requireSupabase().auth.signOut({ scope: 'local' });
    if (error) throw error;
  }, []);

  const notifyDataChanged = useCallback(() => setVersion((version) => version + 1), []);
  const locale = REGIONS.find((region) => region.code === settings.region)?.locale ?? 'en-IE';
  const accountTypeValue = session?.user.user_metadata?.account_type;
  const accountType = accountTypeValue === 'individual' || accountTypeValue === 'organization_admin' ? accountTypeValue : null;

  const value = useMemo(
    () => ({
      db,
      settings,
      settingsLoaded,
      updateSetting,
      session,
      authLoading,
      authError,
      syncError,
      syncReceipts,
      userEmail: session?.user.email ?? null,
      accountType,
      organizationId,
      organizationName,
      organizationRole,
      organizationLoaded,
      updateOrganizationContext,
      signOut,
      deleteAccount,
      dataVersion,
      notifyDataChanged,
      locale,
    }),
    [
      db,
      settings,
      settingsLoaded,
      updateSetting,
      session,
      authLoading,
      authError,
      syncError,
      syncReceipts,
      accountType,
      organizationId,
      organizationName,
      organizationRole,
      organizationLoaded,
      updateOrganizationContext,
      signOut,
      deleteAccount,
      dataVersion,
      notifyDataChanged,
      locale,
    ],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useApp(): AppState {
  const value = useContext(Ctx);
  if (!value) throw new Error('useApp must be used inside AppStateProvider');
  return value;
}

export function useMoney() {
  const { locale } = useApp();
  return useCallback((value: number, currency: string) => formatMoney(value, currency, locale), [locale]);
}

/**
 * Dynamic, scheme-aware email redirect URL.
 *
 * - Inside Expo Go this yields the current dev session's URL,
 *   e.g. `exp://<lan-ip>:8081/--/auth/callback` (regenerates with the
 *   host machine's IP — never hardcoded).
 * - In a dev/production build it yields `receiptly://auth/callback`
 *   (the app scheme declared in app.json).
 */
const APP_SCHEME = 'receiptly';

export function authRedirectUrl(): string {
  return ExpoLinking.createURL('auth/callback', { scheme: APP_SCHEME });
}
