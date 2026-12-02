import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { commerce, type Bonus, type Subscription } from '../api/commerce';
import { useAuth } from '../auth/AuthContext';
import { useT } from '../i18n';

// Subscription tier and bonus balance, shared by Profile, Premium, Pay and Bonus.
type Ctx = {
  sub?: Subscription;
  bonus?: Bonus;
  reload: () => Promise<void>;
  setSub: (s: Subscription) => void;
  setBonus: (b: Bonus) => void;
};
const CommerceCtx = createContext<Ctx | null>(null);

export function CommerceProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { lang } = useT();
  const [sub, setSub] = useState<Subscription>();
  const [bonus, setBonus] = useState<Bonus>();
  const reload = useCallback(async () => {
    if (status !== 'signedIn') {
      setSub(undefined);
      setBonus(undefined);
      return;
    }
    const [s, b] = await Promise.allSettled([commerce.subscription(), commerce.bonus()]);
    if (s.status === 'fulfilled') setSub(s.value);
    if (b.status === 'fulfilled') setBonus(b.value);
  }, [status]);
  useEffect(() => {
    void reload();
  }, [reload, lang]);
  const value = useMemo(() => ({ sub, bonus, reload, setSub, setBonus }), [sub, bonus, reload]);
  return <CommerceCtx.Provider value={value}>{children}</CommerceCtx.Provider>;
}

export function useCommerce(): Ctx {
  const v = useContext(CommerceCtx);
  if (!v) throw new Error('useCommerce outside CommerceProvider');
  return v;
}
