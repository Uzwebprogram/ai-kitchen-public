import { useEffect } from 'react';
import { Stack, SplashScreen } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts, Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold } from '@expo-google-fonts/inter';
import { Poppins_500Medium, Poppins_600SemiBold, Poppins_700Bold } from '@expo-google-fonts/poppins';
import { AuthProvider, useAuth } from '../auth/AuthContext';
import { PrefsProvider } from '../state/prefs';
import { DemoProvider } from '../state/demo';
import { FavoritesProvider } from '../state/favorites';
import { CommerceProvider } from '../state/commerce';
import { PantryProvider } from '../state/pantry';
import { CookProvider } from '../state/cook';
import { LiveProvider } from '../state/live';
import { ContentProvider, useContent } from '../state/content';
import { Blocker } from '../components/Blocker';
import { LangProvider, useT } from '../i18n';
import { colors } from '../theme';

SplashScreen.preventAutoHideAsync().catch(() => undefined);

function RootStack() {
  const { status } = useAuth();
  const { ready: langReady } = useT();
  const { config, needsUpdate } = useContent();
  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });
  const ready = fontsLoaded && langReady && status !== 'loading';

  useEffect(() => {
    if (ready) SplashScreen.hideAsync().catch(() => undefined);
  }, [ready]);

  if (!ready) return null;
  if (config?.maintenance.active) return <Blocker kind="maintenance" message={config.maintenance.message} />;
  if (needsUpdate) return <Blocker kind="update" />;

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    >
      <Stack.Protected guard={status === 'signedIn'} redirectTo="/language">
        <Stack.Screen name="(app)" />
      </Stack.Protected>
      <Stack.Protected guard={status === 'signedOut'} redirectTo="/">
        <Stack.Screen name="(auth)" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <LangProvider>
        <ContentProvider>
          <AuthProvider>
            <PrefsProvider>
              <FavoritesProvider>
                <CommerceProvider>
                  <PantryProvider>
                    <CookProvider>
                      <LiveProvider>
                        <DemoProvider>
                          <StatusBar style="dark" />
                          <RootStack />
                        </DemoProvider>
                      </LiveProvider>
                    </CookProvider>
                  </PantryProvider>
                </CommerceProvider>
              </FavoritesProvider>
            </PrefsProvider>
          </AuthProvider>
        </ContentProvider>
      </LangProvider>
    </SafeAreaProvider>
  );
}
