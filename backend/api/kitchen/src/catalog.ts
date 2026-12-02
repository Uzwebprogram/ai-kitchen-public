import type pg from 'pg';
import { ALLERGENS, label, LEVELS, pick, UNITS, type Lang } from './i18n.ts';

type Row = Record<string, any>;

const RECIPE_COLUMNS = `r.id, r.slug, r.cuisine, r.minutes, r.level, r.kcal, r.protein_g, r.carbs_g, r.fat_g, r.servings, r.image, r.allergens, r.name,
  r.published, r.updated_at, c.id AS category_id, c.slug AS category_slug, c.name AS category_name`;

const grams = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Per serving, estimates: kcal and grams of protein, carbohydrate and fat (null when not set). */
export function nutrition(row: Row) {
  return { kcal: row.kcal ?? null, protein_g: grams(row.protein_g), carbs_g: grams(row.carbs_g), fat_g: grams(row.fat_g) };
}

export function summary(row: Row, lang: Lang, favorites: Set<string> | null) {
  return {
    id: row.id,
    slug: row.slug,
    name: pick(row.name, lang),
    category: { id: row.category_id, slug: row.category_slug, name: pick(row.category_name, lang) },
    cuisine: row.cuisine,
    minutes: row.minutes,
    level: row.level,
    level_label: label(LEVELS, row.level, lang),
    kcal: row.kcal,
    nutrition: nutrition(row),
    servings: row.servings,
    image: row.image,
    allergens: (row.allergens as string[]).map(code => ({ code, name: label(ALLERGENS, code, lang) })),
    ...(favorites ? { is_favorite: favorites.has(row.id) } : {}),
  };
}

export async function favoritesOf(db: pg.Pool, accountId: string | null): Promise<Set<string> | null> {
  if (!accountId) return null;
  const rows = (await db.query('SELECT recipe_id FROM kitchen.favorite WHERE account_id = $1', [accountId])).rows;
  return new Set(rows.map(r => r.recipe_id));
}

export async function categories(db: pg.Pool, lang: Lang) {
  const rows = (await db.query(
    `SELECT c.id, c.slug, c.name, c.image, count(r.id) FILTER (WHERE r.published)::int AS recipe_count
       FROM kitchen.category c LEFT JOIN kitchen.recipe r ON r.category_id = c.id
      GROUP BY c.id ORDER BY c.position`)).rows;
  return rows.map(r => ({ id: r.id, slug: r.slug, name: pick(r.name, lang), image: r.image, recipe_count: r.recipe_count }));
}

export async function products(db: pg.Pool, lang: Lang) {
  const rows = (await db.query('SELECT id, slug, icon, name, pantry_staple FROM kitchen.product ORDER BY slug')).rows;
  return rows
    .map(r => ({ id: r.id, slug: r.slug, name: pick(r.name, lang), icon: r.icon, pantry_staple: r.pantry_staple }))
    .sort((a, b) => a.name.localeCompare(b.name, lang));
}

export type ListFilter = {
  category?: string; cuisine?: string; maxMinutes?: number; levels?: string[]; q?: string;
  excludeAllergens?: string[]; includeUnpublished?: boolean; limit: number; offset: number;
};

export async function listRecipes(db: pg.Pool, f: ListFilter) {
  const where: string[] = [];
  const params: unknown[] = [];
  const add = (sql: string, value: unknown) => { params.push(value); where.push(sql.replace('?', `$${params.length}`)); };
  if (!f.includeUnpublished) where.push('r.published');
  if (f.category) add('c.slug = ?', f.category);
  if (f.cuisine) add('r.cuisine = ?', f.cuisine);
  if (f.maxMinutes) add('r.minutes <= ?', f.maxMinutes);
  if (f.levels?.length) add('r.level = ANY(?)', f.levels);
  if (f.excludeAllergens?.length) add('NOT (r.allergens && ?)', f.excludeAllergens);
  if (f.q) add(`EXISTS (SELECT 1 FROM jsonb_each_text(r.name) t WHERE t.value ILIKE ?)`, `%${f.q.replace(/[\\%_]/g, m => '\\' + m)}%`);
  params.push(f.limit + 1, f.offset);
  const rows = (await db.query(
    `SELECT ${RECIPE_COLUMNS} FROM kitchen.recipe r JOIN kitchen.category c ON c.id = r.category_id
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
      ORDER BY c.position, r.name->>'uz', r.id LIMIT $${params.length - 1} OFFSET $${params.length}`, params)).rows;
  return { rows: rows.slice(0, f.limit), more: rows.length > f.limit };
}

export async function recipeDetail(db: pg.Pool, key: string, lang: Lang, favorites: Set<string> | null, includeUnpublished = false) {
  const byId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(key);
  const row = (await db.query(
    `SELECT ${RECIPE_COLUMNS} FROM kitchen.recipe r JOIN kitchen.category c ON c.id = r.category_id
      WHERE ${byId ? 'r.id = $1' : 'r.slug = $1'} ${includeUnpublished ? '' : 'AND r.published'}`, [key])).rows[0];
  if (!row) return null;
  const [ingredients, steps] = await Promise.all([
    db.query(
      `SELECT i.position, i.name, i.quantity, i.unit, p.id AS product_id, p.slug AS product_slug, p.name AS product_name, p.icon, p.pantry_staple
         FROM kitchen.recipe_ingredient i LEFT JOIN kitchen.product p ON p.id = i.product_id
        WHERE i.recipe_id = $1 ORDER BY i.position`, [row.id]),
    db.query('SELECT position, title, body, timer_seconds FROM kitchen.recipe_step WHERE recipe_id = $1 ORDER BY position', [row.id]),
  ]);
  return {
    ...summary(row, lang, favorites),
    ...(includeUnpublished ? { published: row.published } : {}),
    ingredients: ingredients.rows.map(i => ({
      position: i.position,
      name: pick(i.name, lang),
      quantity: i.quantity === null ? null : Number(i.quantity),
      unit: i.unit,
      unit_label: label(UNITS, i.unit, lang),
      product: i.product_id
        ? { id: i.product_id, slug: i.product_slug, name: pick(i.product_name, lang), icon: i.icon, pantry_staple: i.pantry_staple }
        : null,
    })),
    steps: steps.rows.map(s => ({ position: s.position, title: pick(s.title, lang), body: pick(s.body, lang), timer_seconds: s.timer_seconds })),
  };
}

/**
 * Recipes the user can cook from the given products, best first. Pantry staples (salt, oil,
 * spices) are assumed to be at home and do not count as missing.
 */
export async function matchRecipes(db: pg.Pool, productSlugs: string[], lang: Lang, favorites: Set<string> | null, limit: number) {
  const rows = (await db.query(
    `WITH need AS (
       SELECT i.recipe_id, i.name, p.slug, coalesce(p.pantry_staple, false) AS staple
         FROM kitchen.recipe_ingredient i LEFT JOIN kitchen.product p ON p.id = i.product_id
     ), score AS (
       SELECT recipe_id,
              count(*) FILTER (WHERE NOT staple AND slug = ANY($1))::int AS have,
              count(*) FILTER (WHERE NOT staple)::int AS total,
              coalesce(jsonb_agg(name ORDER BY name->>'uz') FILTER (WHERE NOT staple AND (slug IS NULL OR NOT slug = ANY($1))), '[]') AS missing
         FROM need GROUP BY recipe_id
     )
     SELECT ${RECIPE_COLUMNS}, s.have, s.total, s.missing
       FROM score s JOIN kitchen.recipe r ON r.id = s.recipe_id JOIN kitchen.category c ON c.id = r.category_id
      WHERE r.published AND s.have > 0
      ORDER BY (s.total - s.have), s.have DESC, r.minutes LIMIT $2`, [productSlugs, limit])).rows;
  return rows.map(r => ({
    recipe: summary(r, lang, favorites),
    have_count: r.have,
    total_count: r.total,
    missing: (r.missing as Record<string, string>[]).map(n => pick(n, lang)),
  }));
}
