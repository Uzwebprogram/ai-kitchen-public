import { api } from './http';

// Shapes from contracts/openapi/kitchen.json (texts arrive in the Accept-Language language).
export type Category = {
  id: string;
  slug: string;
  name: string;
  image: string;
  recipe_count: number;
};
export type RecipeSummary = {
  id: string;
  slug: string;
  name: string;
  category: { id: string; slug: string; name: string };
  cuisine: 'uz' | 'int';
  minutes: number;
  level: 'easy' | 'medium' | 'hard';
  level_label: string;
  kcal: number;
  nutrition?: Nutrition;
  servings: number;
  image: string;
  allergens: { code: string; name: string }[];
  is_favorite?: boolean;
};

/** Per serving (one person), estimates. */
export type Nutrition = { kcal: number | null; protein_g: number | null; carbs_g: number | null; fat_g: number | null };

/** One Tashkent day of the food diary: dishes from completed cooking sessions. */
export type DiaryDay = {
  date: string;
  totals: { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
  dishes: { session_id: string; finished_at: string; recipe: { slug: string; name: string; image: string; servings: number }; nutrition: Nutrition }[];
};
export type Ingredient = {
  position: number;
  name: string;
  quantity: number | null;
  unit: string;
  unit_label: string;
  product: {
    id: string;
    slug: string;
    name: string;
    icon: string;
    pantry_staple: boolean;
  } | null;
};
export type Step = {
  position: number;
  title: string;
  body: string;
  timer_seconds: number | null;
};
export type Recipe = RecipeSummary & {
  ingredients: Ingredient[];
  steps: Step[];
};
export type Product = {
  id: string;
  slug: string;
  name: string;
  icon: string;
  pantry_staple: boolean;
};
export type Match = {
  recipe: RecipeSummary;
  have_count: number;
  total_count: number;
  missing: string[];
};
export type ScanResult = {
  scan_id: string;
  status: 'ok' | 'clarify' | 'degraded';
  reason: 'nothing_recognised' | 'invalid_format' | 'providers_unavailable' | null;
  allowed_mode: 'manual' | null;
  products: (Product & { confidence: number })[];
  recipes: Match[];
  /** Which model answered; fallback_used means the backup (mock) answered instead of the primary. */
  source?: { provider: string; model: string; fallback_used: boolean };
};
export type SessionTimer = {
  id: string;
  step: number;
  label: string | null;
  seconds: number;
  ends_at: string;
  status: 'running' | 'expired' | 'cancelled';
  remaining_seconds: number;
};
export type CookingSession = {
  id: string;
  recipe: { id: string; slug: string; name: string; image: string };
  status: 'active' | 'paused' | 'completed' | 'abandoned';
  start_mode: 'beginning' | 'middle';
  current_step: number; // a step position
  completed_steps: number[];
  products: string[];
  version: number;
  steps: Step[];
  timers: SessionTimer[];
  server_time: string;
};
export type SessionAction =
  | { type: 'advance' | 'back' | 'pause' | 'resume' | 'finish' | 'abandon' }
  | { type: 'go_to'; step: number }
  | { type: 'start_timer'; seconds?: number; label?: string }
  | { type: 'cancel_timer'; timer_id: string }
  | { type: 'set_products'; products: string[] };
export type Page<T> = { items: T[]; next_cursor: string | null };

export type RecipeQuery = {
  exclude_allergens?: string;
  category?: string;
  cuisine?: 'uz' | 'int';
  max_minutes?: number;
  level?: string;
  q?: string;
  limit?: number;
  cursor?: string;
};

const qs = (o: Record<string, string | number | undefined>) => {
  const p = Object.entries(o).filter(([, v]) => v !== undefined && v !== '');
  return p.length ? '?' + p.map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join('&') : '';
};

export const kitchen = {
  categories: () => api<{ items: Category[] }>('/v1/catalog/categories', { auth: 'optional' }),
  recipes: (q: RecipeQuery = {}) => api<Page<RecipeSummary>>('/v1/recipes' + qs(q), { auth: 'optional' }),
  recipe: (idOrSlug: string) =>
    api<Recipe>(`/v1/recipes/${encodeURIComponent(idOrSlug)}`, {
      auth: 'optional',
    }),
  products: () => api<{ items: Product[] }>('/v1/catalog/products', { auth: 'optional' }),
  match: (product_slugs: string[]) =>
    api<{ items: Match[] }>('/v1/recipes/match', {
      method: 'POST',
      body: { product_slugs },
      auth: 'optional',
    }),
  // One Idempotency-Key per photo: a retry with the same key is not re-scanned or charged twice.
  scan: (image_base64: string, key: string) =>
    api<ScanResult>('/v1/scans', {
      method: 'POST',
      body: { image_base64 },
      auth: 'required',
      idempotencyKey: key,
    }),
  startSession: (b: { session_id: string; recipe_id: string; start_step?: number; products?: string[] }) =>
    api<CookingSession>('/v1/me/cooking-sessions', {
      method: 'POST',
      body: b,
      auth: 'required',
    }),
  sessions: (status = 'active,paused') =>
    api<{
      items: (Pick<CookingSession, 'id' | 'recipe' | 'status' | 'current_step' | 'version'> & { step_count: number; updated_at: string })[];
    }>(`/v1/me/cooking-sessions?status=${status}`, { auth: 'required' }),
  session: (id: string) => api<CookingSession>(`/v1/me/cooking-sessions/${id}`, { auth: 'required' }),
  // action_id makes a resend idempotent; base_version guards against another device's change.
  act: (id: string, b: SessionAction & { action_id: string; base_version: number }) =>
    api<{ applied: boolean; session: CookingSession }>(`/v1/me/cooking-sessions/${id}/actions`, { method: 'POST', body: b, auth: 'required' }),
  favorites: () => api<Page<RecipeSummary>>('/v1/me/favorites', { auth: 'required' }),
  /** Food diary; without dates the last 14 days up to today (Tashkent). */
  diary: (from?: string, to?: string) => api<{ from: string; to: string; days: DiaryDay[] }>('/v1/me/nutrition' + qs({ from, to }), { auth: 'required' }),
  addFavorite: (id: string) => api<void>(`/v1/me/favorites/${id}`, { method: 'PUT', auth: 'required' }),
  removeFavorite: (id: string) => api<void>(`/v1/me/favorites/${id}`, { method: 'DELETE', auth: 'required' }),
};
