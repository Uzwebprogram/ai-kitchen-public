import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

// Products the person has confirmed for "what can I cook", as Kitchen product slugs.
// A photo scan (POST /v1/scans) fills the list; low-confidence products start as `uncertain`.
export type PantryItem = {
  slug: string;
  qty?: string;
  expires?: string | null;
  uncertain?: boolean;
  confidence?: number;
};

type Ctx = {
  items: PantryItem[];
  /** The last scan was answered by the backup model (primary AI unavailable). */
  fallback: boolean;
  setFallback: (v: boolean) => void;
  set: (items: PantryItem[]) => void;
  add: (slug: string) => void;
  remove: (slug: string) => void;
  confirm: (slug: string) => void;
};
const PantryCtx = createContext<Ctx | null>(null);

export function PantryProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<PantryItem[]>([]);
  const [fallback, setFallback] = useState(false);
  const value = useMemo<Ctx>(
    () => ({
      items,
      fallback,
      setFallback,
      set: setItems,
      add: (slug) => setItems((s) => (s.some((x) => x.slug === slug) ? s : [...s, { slug }])),
      remove: (slug) => setItems((s) => s.filter((x) => x.slug !== slug)),
      confirm: (slug) => setItems((s) => s.map((x) => (x.slug === slug ? { ...x, uncertain: false } : x))),
    }),
    [items, fallback],
  );
  return <PantryCtx.Provider value={value}>{children}</PantryCtx.Provider>;
}

export function usePantry(): Ctx {
  const v = useContext(PantryCtx);
  if (!v) throw new Error('usePantry outside PantryProvider');
  return v;
}
