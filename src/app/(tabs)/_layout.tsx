import { Redirect, Tabs } from 'expo-router';
import type { ColorValue } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Icon, type IconName } from '@/components/ui/Icon';
import { useApp } from '@/state/AppState';
import { colors, fonts } from '@/theme/tokens';

const tab = (name: IconName, active: IconName) =>
  function TabIcon({ color, focused }: { color: ColorValue; focused: boolean }) {
    return <Icon name={focused ? active : name} size={22} color={String(color)} />;
  };

export default function TabsLayout() {
  const { settings, settingsLoaded } = useApp();
  const insets = useSafeAreaInsets();
  if (!settingsLoaded) return null;
  if (!settings.onboardingComplete) return <Redirect href="/onboarding" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.inkSubtle,
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 11 },
        tabBarStyle: {
          backgroundColor: colors.surface,
          borderTopColor: colors.border,
          height: 58 + Math.max(insets.bottom, 8),
          paddingTop: 6,
          paddingBottom: Math.max(insets.bottom, 8),
        },
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: tab('home-outline', 'home') }} />
      <Tabs.Screen name="history" options={{ title: 'Receipts', tabBarIcon: tab('receipt-outline', 'receipt') }} />
      <Tabs.Screen name="reports" options={{ title: 'Reports', tabBarIcon: tab('bar-chart-outline', 'bar-chart') }} />
      <Tabs.Screen name="settings" options={{ title: 'Settings', tabBarIcon: tab('settings-outline', 'settings') }} />
    </Tabs>
  );
}
