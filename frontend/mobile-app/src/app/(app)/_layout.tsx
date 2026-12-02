import { Stack } from 'expo-router';
import { colors } from '../../theme';

export const unstable_settings = { anchor: '(tabs)' };

export default function AppLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="onboarding/lang" options={{ gestureEnabled: false }} />
      <Stack.Screen name="onboarding/prefs" />
    </Stack>
  );
}
