import Keycloak from 'keycloak-js';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { config } from '../config';
import { useT } from '../i18n';
import { permissionsFor, STAFF_ROLES, type StaffRole } from './roles';

export type Staff = {
  id: string;
  username: string;
  name: string;
  email?: string;
  roles: StaffRole[];
  permissions: Set<string>;
  all: boolean;
};

type State = { status: 'loading' } | { status: 'error' } | { status: 'signedOut' } | { status: 'signedIn'; staff: Staff };

type Auth = State & {
  login: () => void;
  logout: () => void;
  getToken: () => Promise<string | undefined>;
};

const Ctx = createContext<Auth | null>(null);

// One instance per page load; React StrictMode mounts effects twice in dev.
const keycloak = new Keycloak({ url: config.keycloakUrl, realm: config.realm, clientId: config.clientId });
let initPromise: Promise<boolean> | null = null;

function staffFrom(kc: Keycloak): Staff {
  const t = (kc.tokenParsed ?? {}) as Record<string, unknown> & { realm_access?: { roles?: string[] } };
  const roles = (t.realm_access?.roles ?? []).filter((r): r is StaffRole => (STAFF_ROLES as readonly string[]).includes(r));
  const { all, permissions } = permissionsFor(roles);
  const username = String(t.preferred_username ?? '');
  return {
    id: String(t.sub ?? ''),
    username,
    name: String(t.name ?? '') || username,
    email: typeof t.email === 'string' ? t.email : undefined,
    roles,
    permissions,
    all,
  };
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const { lang } = useT();

  useEffect(() => {
    initPromise ??= keycloak.init({
      onLoad: 'check-sso',
      pkceMethod: 'S256',
      checkLoginIframe: false,
      // Tokens stay in memory only; a reload goes through check-sso again.
    });
    initPromise.then((ok) => setState(ok ? { status: 'signedIn', staff: staffFrom(keycloak) } : { status: 'signedOut' })).catch(() => setState({ status: 'error' }));

    keycloak.onTokenExpired = () => {
      keycloak.updateToken(30).catch(() => setState({ status: 'signedOut' }));
    };
    keycloak.onAuthRefreshSuccess = () => setState({ status: 'signedIn', staff: staffFrom(keycloak) });
    keycloak.onAuthLogout = () => setState({ status: 'signedOut' });
  }, []);

  const value = useMemo<Auth>(
    () => ({
      ...state,
      // ui_locales: the Keycloak sign-in and TOTP pages open in the language picked here.
      login: () => void keycloak.login({ redirectUri: window.location.href, locale: lang }),
      logout: () => void keycloak.logout({ redirectUri: window.location.origin + '/' }),
      getToken: async () => {
        try {
          await keycloak.updateToken(30);
          return keycloak.token;
        } catch {
          setState({ status: 'signedOut' });
          return undefined;
        }
      },
    }),
    [state, lang],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): Auth {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}
