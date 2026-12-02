import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { ApiError } from '../api/accounts';
import { kitchen, type CookingSession, type Recipe, type SessionAction } from '../api/kitchen';
import { useAuth } from '../auth/AuthContext';
import { useT } from '../i18n';
import { usePantry } from './pantry';

/**
 * Cooking session state backed by Kitchen (/v1/me/cooking-sessions). The server holds the truth:
 * every change is an action with its own action_id and the version we last saw. A conflict hands
 * back the real session; a network failure keeps the action queued and resends it unchanged.
 */
type Pending = SessionAction & { action_id: string; base_version: number };
type Ctx = {
  /** Recipe picked on the recipe screen (ingredients, servings) before a session starts. */
  recipe?: Recipe;
  servings: number;
  session?: CookingSession;
  /** Index of the current step in session.steps (or 0 before a session exists). */
  stepIndex: number;
  steps: Recipe['steps'];
  checked: number[];
  offline: boolean;
  pending: number;
  /** Device time when the current snapshot arrived; timers count down from remaining_seconds as of then. */
  receivedAt: number;
  prepare: (r: Recipe, servings: number) => void;
  begin: (startStep?: number) => Promise<CookingSession | undefined>;
  act: (a: SessionAction) => Promise<CookingSession | undefined>;
  /** Continue a session (from the home card); a paused one is resumed on the server first. */
  resume: (s: CookingSession) => Promise<void>;
  retry: () => Promise<CookingSession | undefined>;
  /** Take a session pushed by the Live Gateway (snapshot, applied suggestion, conflict). */
  adopt: (s: CookingSession) => void;
  latest?: CookingSession;
  refreshLatest: () => void;
  toggle: (position: number) => void;
  qty: (q: number | null) => string | null;
};
const CookCtx = createContext<Ctx | null>(null);

export function CookProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const { lang } = useT();
  const pantry = usePantry();
  const [recipe, setRecipe] = useState<Recipe>();
  const [servings, setServings] = useState(4);
  const [session, setSessionState] = useState<CookingSession>();
  const [checked, setChecked] = useState<number[]>([]);
  const [offline, setOffline] = useState(false);
  const [latest, setLatest] = useState<CookingSession>();
  const [receivedAt, setReceivedAt] = useState(0);
  const queue = useRef<Pending[]>([]);
  const [pending, setPending] = useState(0);

  const setSession = useCallback((s: CookingSession | undefined) => {
    setSessionState(s);
    if (s) {
      setReceivedAt(Date.now());
      setLatest(s.status === 'active' || s.status === 'paused' ? s : undefined);
    }
  }, []);

  // Ingredients come from the recipe detail; keep it in step with the session's recipe and language.
  const recipeKey = session?.recipe.id ?? recipe?.id;
  useEffect(() => {
    if (recipeKey)
      kitchen
        .recipe(recipeKey)
        .then(setRecipe)
        .catch(() => undefined);
  }, [recipeKey, lang]);

  // The most recent unfinished session, for the home "continue" card.
  const refreshLatest = useCallback(() => {
    if (status !== 'signedIn') return setLatest(undefined);
    // The list holds summaries; fetch the full snapshot (steps, timers) of the newest one.
    kitchen
      .sessions()
      .then((r) => (r.items[0] ? kitchen.session(r.items[0].id) : undefined))
      .then(setLatest)
      .catch(() => undefined);
  }, [status]);
  useEffect(refreshLatest, [refreshLatest, lang]);

  const flush = useCallback(async (): Promise<CookingSession | undefined> => {
    let last: CookingSession | undefined;
    while (queue.current.length) {
      const a = queue.current[0];
      const id = session?.id;
      if (!id) break;
      try {
        const r = await kitchen.act(id, a);
        last = r.session;
      } catch (e) {
        if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') {
          // Another device moved first: adopt the real state and drop the stale action.
          last = (e.details as { session?: CookingSession }).session;
        } else if (e instanceof ApiError && (e.code === 'NETWORK_ERROR' || e.retryable)) {
          setOffline(true);
          throw e;
        } else {
          queue.current.shift();
          setPending(queue.current.length);
          throw e;
        }
      }
      queue.current.shift();
      setPending(queue.current.length);
    }
    setOffline(false);
    if (last) setSession(last);
    return last;
  }, [session?.id, setSession]);

  // Resend queued actions when the app comes back to the foreground.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && queue.current.length) flush().catch(() => undefined);
    });
    return () => sub.remove();
  }, [flush]);

  const value = useMemo<Ctx>(() => {
    const steps = session?.steps ?? recipe?.steps ?? [];
    const stepIndex = session
      ? Math.max(
          0,
          steps.findIndex((s) => s.position === session.current_step),
        )
      : 0;
    return {
      recipe,
      servings,
      session,
      stepIndex,
      steps,
      checked,
      offline,
      pending,
      receivedAt,
      latest,
      refreshLatest,
      prepare: (r, s) => {
        setRecipe(r);
        setServings(s);
        setSessionState(undefined);
        queue.current = [];
        setPending(0);
        setChecked(r.ingredients.filter((x) => x.product?.pantry_staple).map((x) => x.position));
      },
      begin: async (startStep) => {
        if (!recipe) return undefined;
        const products = pantry.items.filter((x) => !x.uncertain).map((x) => x.slug);
        // The app creates the session id, so a resend after a dropped connection returns the same session.
        const s = await kitchen.startSession({
          session_id: randomUUID(),
          recipe_id: recipe.id,
          ...(startStep ? { start_step: startStep } : {}),
          ...(products.length ? { products } : {}),
        });
        setSession(s);
        return s;
      },
      act: async (a) => {
        if (!session) return undefined;
        // Optimistic version: queued actions after the first are based on the version the first will produce.
        queue.current.push({
          ...a,
          action_id: randomUUID(),
          base_version: session.version + queue.current.length,
        } as Pending);
        setPending(queue.current.length);
        try {
          return await flush();
        } catch {
          return undefined;
        }
      },
      retry: () => flush().catch(() => undefined),
      adopt: (s) => setSession(s),
      resume: async (s) => {
        setSession(s);
        queue.current = [];
        setPending(0);
        // Uses the snapshot passed in: state from setSession is not visible until the next render.
        if (s.status === 'paused') {
          try {
            const r = await kitchen.act(s.id, {
              type: 'resume',
              action_id: randomUUID(),
              base_version: s.version,
            });
            setSession(r.session);
          } catch (e) {
            if (e instanceof ApiError && e.code === 'VERSION_CONFLICT') {
              const real = (e.details as { session?: CookingSession }).session;
              if (real) setSession(real);
            }
          }
        }
      },
      toggle: (p) => setChecked((c) => (c.includes(p) ? c.filter((x) => x !== p) : [...c, p])),
      qty: (q) => {
        if (q == null || !recipe) return null;
        const v = (q * servings) / recipe.servings;
        return Number.isInteger(v) ? String(v) : v.toFixed(1).replace('.', ',');
      },
    };
  }, [recipe, servings, session, checked, offline, pending, receivedAt, latest, refreshLatest, flush, pantry.items, setSession]);
  return <CookCtx.Provider value={value}>{children}</CookCtx.Provider>;
}

export function useCook(): Ctx {
  const v = useContext(CookCtx);
  if (!v) throw new Error('useCook outside CookProvider');
  return v;
}
