import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { olderThan, operations, type AppConfig, type HomeContent } from '../api/operations';
import { useT } from '../i18n';

// Remote app config and home content from Operations, refreshed on language change.
type Ctx = {
  config?: AppConfig;
  home?: HomeContent;
  needsUpdate: boolean;
  flag: (k: string) => boolean;
};
const ContentCtx = createContext<Ctx>({ needsUpdate: false, flag: () => true });

export function ContentProvider({ children }: { children: ReactNode }) {
  const { lang } = useT();
  const [config, setConfig] = useState<AppConfig>();
  const [home, setHome] = useState<HomeContent>();
  useEffect(() => {
    operations
      .appConfig()
      .then((d) => setConfig(d.content))
      .catch(() => undefined);
    operations
      .home()
      .then((d) => setHome(d.content))
      .catch(() => undefined);
  }, [lang]);
  const value = useMemo<Ctx>(() => {
    const version = Constants.expoConfig?.version ?? '0.0.0';
    const min = config?.min_version[Platform.OS === 'android' ? 'android' : 'ios'];
    // A missing flag counts as on, so a config outage never hides features.
    return {
      config,
      home,
      needsUpdate: !!min && olderThan(version, min),
      flag: (k) => config?.flags[k] ?? true,
    };
  }, [config, home]);
  return <ContentCtx.Provider value={value}>{children}</ContentCtx.Provider>;
}

export const useContent = () => useContext(ContentCtx);
