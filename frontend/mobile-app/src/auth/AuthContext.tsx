import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Alert, AppState } from 'react-native';
import { setBlockedHandler, setTokenProvider } from '../api/http';
import { accounts, ApiError, type Session, type Tokens } from '../api/accounts';
import { decodeJwt } from './jwt';
import { storage } from './storage';

type Status = 'loading' | 'signedOut' | 'signedIn';

type AuthState = {
  status: Status;
  accountId: string | null;
  phone: string | null;
  /** True right after the first login of a new account: show onboarding. */
  needsOnboarding: boolean;
  /** Returns a fresh access token, refreshing it when it is close to expiry. */
  getAccessToken: () => Promise<string | null>;
  completeLogin: (session: Session, phone: string) => Promise<void>;
  finishOnboarding: () => void;
  signOut: () => Promise<void>;
};

const Ctx = createContext<AuthState | null>(null);

const SKEW_MS = 30_000;

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<Status>('loading');
  const [accountId, setAccountId] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const access = useRef<{ token: string; exp: number } | null>(null);
  const inflight = useRef<Promise<string | null> | null>(null);

  const applyTokens = useCallback(async (t: Tokens) => {
    access.current = { token: t.access_token, exp: Date.now() + t.expires_in_seconds * 1000 };
    await storage.setRefresh(t.refresh_token);
    const sub = decodeJwt(t.access_token).sub;
    if (typeof sub === 'string') setAccountId(sub);
  }, []);

  const dropSession = useCallback(async () => {
    access.current = null;
    await storage.clearSession();
    setAccountId(null);
    setPhone(null);
    setStatus('signedOut');
  }, []);

  const refresh = useCallback((): Promise<string | null> => {
    // Refresh tokens rotate and a reused one ends the session, so never run two at once.
    if (inflight.current) return inflight.current;
    inflight.current = (async () => {
      const rt = await storage.getRefresh();
      if (!rt) {
        await dropSession();
        return null;
      }
      try {
        const t = await accounts.refresh(rt);
        await applyTokens(t);
        return t.access_token;
      } catch (e) {
        if (e instanceof ApiError && e.code === 'ACCOUNT_BLOCKED') {
          Alert.alert('', e.message);
          await dropSession();
        } else if (e instanceof ApiError && (e.code === 'AUTH_INVALID_REFRESH_TOKEN' || e.code === 'VALIDATION_ERROR')) await dropSession();
        return null; // offline or 503: keep the refresh token and try again later
      } finally {
        inflight.current = null;
      }
    })();
    return inflight.current;
  }, [applyTokens, dropSession]);

  const getAccessToken = useCallback(async () => {
    const a = access.current;
    if (a && a.exp - SKEW_MS > Date.now()) return a.token;
    return refresh();
  }, [refresh]);

  useEffect(() => {
    (async () => {
      const rt = await storage.getRefresh();
      if (!rt) return setStatus('signedOut');
      setPhone(await storage.getPhone());
      // Signed in while a refresh token is held; an explicit rejection signs out.
      setStatus('signedIn');
      await refresh();
    })();
  }, [refresh]);

  useEffect(() => setTokenProvider(getAccessToken), [getAccessToken]);
  // A blocked account (403 ACCOUNT_BLOCKED from any API) sees the server's message and is signed out.
  useEffect(
    () =>
      setBlockedHandler((message) => {
        Alert.alert('', message);
        void dropSession();
      }),
    [dropSession],
  );

  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && status === 'signedIn') void getAccessToken();
    });
    return () => sub.remove();
  }, [status, getAccessToken]);

  const completeLogin = useCallback(
    async (session: Session, e164: string) => {
      await applyTokens(session);
      await storage.setPhone(e164);
      setAccountId(session.account_id);
      setPhone(e164);
      setNeedsOnboarding(session.is_new_account);
      setStatus('signedIn');
    },
    [applyTokens],
  );

  const signOut = useCallback(async () => {
    const rt = await storage.getRefresh();
    if (rt) await accounts.logout(rt).catch(() => undefined); // best effort; local session is cleared anyway
    await dropSession();
  }, [dropSession]);

  const value = useMemo<AuthState>(
    () => ({
      status,
      accountId,
      phone,
      needsOnboarding,
      getAccessToken,
      completeLogin,
      finishOnboarding: () => setNeedsOnboarding(false),
      signOut,
    }),
    [status, accountId, phone, needsOnboarding, getAccessToken, completeLogin, signOut],
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

export function maskPhone(e164: string | null): string {
  if (!e164) return '';
  const d = e164.replace(/^\+998/, '');
  return `+998 ${d.slice(0, 2)} *** ${d.slice(5, 7)} ${d.slice(7, 9)}`;
}

export function formatPhone(digits: string): string {
  const d = digits;
  return [d.slice(0, 2), d.slice(2, 5), d.slice(5, 7), d.slice(7, 9)].filter(Boolean).join(' ');
}
