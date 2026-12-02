import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { kitchen, type RecipeSummary } from '../api/kitchen';
import { useAuth } from '../auth/AuthContext';
import { useT } from '../i18n';

// Favourites live in Kitchen (/v1/me/favorites); toggles are optimistic and roll back on failure.
type Ctx = {
  items: RecipeSummary[];
  has: (id: string) => boolean;
  toggle: (r: RecipeSummary) => void;
  toggleSlug: (slug: string) => void;
  reload: () => void;
  loading: boolean;
};
const FavCtx = createContext<Ctx | null>(null);

export function FavoritesProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { lang } = useT();
  const [items, setItems] = useState<RecipeSummary[]>([]);
  const [loading, setLoading] = useState(false);

  const reload = useCallback(() => {
    if (status !== 'signedIn') return setItems([]);
    setLoading(true);
    kitchen
      .favorites()
      .then((p) => setItems(p.items))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  }, [status]);
  useEffect(reload, [reload, lang]);

  const toggle = useCallback((r: RecipeSummary) => {
    setItems((cur) => {
      const on = cur.some((x) => x.id === r.id);
      const next = on ? cur.filter((x) => x.id !== r.id) : [r, ...cur];
      (on ? kitchen.removeFavorite(r.id) : kitchen.addFavorite(r.id)).catch(() => setItems(cur));
      return next;
    });
  }, []);

  const toggleSlug = useCallback(
    (slug: string) => {
      kitchen
        .recipe(slug)
        .then(toggle)
        .catch(() => undefined);
    },
    [toggle],
  );

  const value = useMemo<Ctx>(
    () => ({
      items,
      has: (id) => items.some((x) => x.id === id),
      toggle,
      toggleSlug,
      reload,
      loading,
    }),
    [items, toggle, toggleSlug, reload, loading],
  );
  return <FavCtx.Provider value={value}>{children}</FavCtx.Provider>;
}

export function useFavorites(): Ctx {
  const v = useContext(FavCtx);
  if (!v) throw new Error('useFavorites outside FavoritesProvider');
  return v;
}
