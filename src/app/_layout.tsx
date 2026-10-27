import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_500Medium } from '@expo-google-fonts/inter/500Medium';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { useFonts } from 'expo-font';
import { NavigationBar } from 'expo-navigation-bar';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { SQLiteProvider } from 'expo-sqlite';
import { StatusBar } from 'expo-status-bar';
import { Suspense, useEffect } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BrandSplash } from '@/components/BrandSplash';
import { APP_CONFIG } from '@/config/app';
import { migrate, type Db } from '@/db/schema';
import { AppStateProvider, useApp } from '@/state/AppState';
import { colors } from '@/theme/tokens';

SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 300, fade: true });

function Navigator() {
  const { settingsLoaded } = useApp();
  useEffect(() => {
    if (settingsLoaded) SplashScreen.hideAsync().catch(() => {});
  }, [settingsLoaded]);
  if (!settingsLoaded) return <View style={{ flex: 1, backgroundColor: colors.bg }} />;
  return (
    <BrandSplash>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation: 'slide_from_right' }}>
        <Stack.Screen name="(tabs)" />
        <Stack.Screen name="onboarding" options={{ animation: 'fade', gestureEnabled: false }} />
        <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', animation: 'slide_from_bottom' }} />
        <Stack.Screen name="process" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="review" />
        <Stack.Screen name="receipt/[id]" />
      </Stack>
    </BrandSplash>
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
