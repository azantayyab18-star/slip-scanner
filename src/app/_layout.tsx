import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { useFonts } from 'expo-font';
import { NavigationBar } from 'expo-navigation-bar';
import { router, Stack, useSegments } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { Suspense, useEffect } from 'react';
import { StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BrandSplash } from '@/components/BrandSplash';
import { APP_CONFIG } from '@/config/app';
import { LoadingState } from '@/components/ui/Feedback';
import { Screen } from '@/components/ui/Screen';
import { migrate, type Db } from '@/db/schema';
import { AppStateProvider, useApp } from '@/state/AppState';
import { supabaseConfigured } from '@/services/supabase';
import { colors } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 300, fade: true });

export const unstable_settings = {
  anchor: '(tabs)',
};

function Navigator() {
  const {
    settings,
    settingsLoaded,
    session,
    authLoading,
    accountType,
    organizationId,
    organizationLoaded,
  } = useApp();
  const segments = useSegments();
  const currentRoute = segments[0];
  const needsOrgSetup = accountType === 'organization_admin' && !organizationId;
  useEffect(() => {
    if (settingsLoaded) SplashScreen.hideAsync().catch(() => {});
  }, [settingsLoaded]);
  useEffect(() => {
    if (!settingsLoaded || authLoading) return;
    if (!supabaseConfigured || !session) {
      if (currentRoute !== 'account') router.replace('/account');
      return;
    }
    if (!organizationLoaded) return;
    if (needsOrgSetup) {
      if (currentRoute !== 'org-create') router.replace('/org-create');
      return;
    }
    if (settings.receiptSyncConsent === 'pending') {
      if (currentRoute !== 'sync-local') router.replace('/sync-local');
      return;
    }
    if (currentRoute === 'account' || currentRoute === 'org-create' || currentRoute === 'sync-local') {
      router.replace('/');
    }
  }, [
    settingsLoaded,
    authLoading,
    session,
    organizationLoaded,
    organizationId,
    accountType,
    needsOrgSetup,
    settings.receiptSyncConsent,
    currentRoute,
  ]);
  const routingToAccount = (!supabaseConfigured || !session) && currentRoute !== 'account';
  const routingToOrganization = Boolean(
    session &&
      organizationLoaded &&
    needsOrgSetup &&
      currentRoute !== 'org-create',
  );
  const routingToReceiptConsent = Boolean(
    session &&
      organizationLoaded &&
    !needsOrgSetup &&
      settings.receiptSyncConsent === 'pending' &&
      currentRoute !== 'sync-local',
  );
  const isLoading = Boolean(
    !settingsLoaded ||
    authLoading ||
    (session && !organizationLoaded) ||
    routingToAccount ||
    routingToOrganization ||
    routingToReceiptConsent,
  );
  const loadingLabel = !settingsLoaded
    ? 'Loading your settings…'
    : authLoading
      ? 'Checking your sign-in…'
      : session && !organizationLoaded
        ? 'Loading organisation access…'
        : routingToAccount
          ? 'Opening sign in…'
          : routingToOrganization
            ? 'Opening organisation setup…'
            : routingToReceiptConsent
              ? 'Opening receipt sync…'
              : 'Opening your account…';
  return (
    <View style={{ flex: 1 }}>
      <BrandSplash>
        <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'slide_from_right' }}>
          <Stack.Screen name="account" options={{ gestureEnabled: false }} />
          <Stack.Screen name="auth/callback" options={{ gestureEnabled: false }} />
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
          <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
          <Stack.Screen name="process" options={{ gestureEnabled: false, animation: 'fade' }} />
          <Stack.Screen name="review" />
          <Stack.Screen name="receipt/[id]" />
          <Stack.Screen name="org-create" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="org-join" options={{ presentation: 'fullScreenModal' }} />
          <Stack.Screen name="org-members" options={{ presentation: 'modal' }} />
          <Stack.Screen name="org-receipts" options={{ presentation: 'modal' }} />
          <Stack.Screen name="sync-local" options={{ gestureEnabled: false }} />
        </Stack>
      </BrandSplash>
      {isLoading ? (
        <View style={StyleSheet.absoluteFill} pointerEvents="auto">
          <Screen scroll={false}>
            <LoadingState label={loadingLabel} />
          </Screen>
        </View>
      ) : null}
    </View>
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({ Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold });
  if (!fontsLoaded && !fontError) return null;
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      {/* Hide Android's back/home/recents bar; a swipe up from the bottom edge shows it briefly. */}
      <NavigationBar hidden style="dark" />
      <Suspense fallback={<View style={{ flex: 1, backgroundColor: colors.bg }} />}>
        <SQLiteProvider databaseName={APP_CONFIG.databaseName} onInit={(db) => migrate(db as unknown as Db)} useSuspense>
          <AppStateProvider>
            <Navigator />
          </AppStateProvider>
        </SQLiteProvider>
      </Suspense>
    </SafeAreaProvider>
  );
}
