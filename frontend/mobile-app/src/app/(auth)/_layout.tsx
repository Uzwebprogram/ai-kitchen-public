import { Stack } from 'expo-router';

export const unstable_settings = { anchor: 'language' };

export default function AuthLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: '#fff' },
      }}
    />
  );
}
