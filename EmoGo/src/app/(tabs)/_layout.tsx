import { Tabs } from 'expo-router/js-tabs';
import { StyleSheet, View } from 'react-native';

import { COLORS } from '@/emogo';

// Minimal geometric tab indicator (no emojis)
function TabIndicator({ focused, variant }: { focused: boolean; variant: 'home' | 'settings' }) {
  return (
    <View
      style={[
        styles.iconBox,
        variant === 'home' ? styles.homeShape : styles.settingsShape,
        { borderColor: focused ? COLORS.primary : COLORS.textSecondary },
        focused && { backgroundColor: COLORS.primarySoft },
      ]}
    />
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: COLORS.primary,
        tabBarInactiveTintColor: COLORS.textSecondary,
        tabBarStyle: {
          backgroundColor: COLORS.card,
          borderTopColor: COLORS.border,
          height: 62,
          paddingBottom: 8,
          paddingTop: 6,
        },
        tabBarLabelStyle: {
          fontSize: 12,
          fontWeight: '600',
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: 'Home',
          tabBarIcon: ({ focused }) => <TabIndicator focused={focused} variant="home" />,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ focused }) => <TabIndicator focused={focused} variant="settings" />,
        }}
      />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconBox: {
    width: 16,
    height: 16,
    borderWidth: 2,
  },
  homeShape: {
    borderRadius: 4,
  },
  settingsShape: {
    borderRadius: 8,
  },
});
