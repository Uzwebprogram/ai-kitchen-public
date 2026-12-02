// Loads seed/demo-catalog.json: the prototype's demo catalog in uz/ru/en.
// Idempotent upsert by slug, so it can run on every deploy of a dev or demo stack.
// Runs as the schema owner, after migrations.
import { readFile } from 'node:fs/promises';
import pg from 'pg';
import { uuidv7 } from './ids.ts';

type Text = Record<string, string>;
type Seed = {
  categories: { slug: string; image: string; name: Text }[];
  products: { slug: string; icon: string; name: Text; pantry_staple: boolean }[];
  recipes: {
    slug: string; image: string; category: string; cuisine: string; minutes: number; level: string;
    kcal: number; protein_g: number; carbs_g: number; fat_g: number; servings: number; allergens: string[]; name: Text;
    ingredients: { product: string | null; quantity: number | null; unit: string; name: Text }[];
    steps: { title: Text; body: Text; timer_seconds: number | null }[];
  }[];
};

const seed: Seed = JSON.parse(await readFile(new URL('../seed/demo-catalog.json', import.meta.url), 'utf8'));
const db = new pg.Client();
await db.connect();
const id = async (sql: string, params: unknown[]) => (await db.query(sql, params)).rows[0].id as string;
try {
  await db.query('BEGIN');
  const categories = new Map<string, string>();
  for (const [i, c] of seed.categories.entries()) {
    categories.set(c.slug, await id(
      `INSERT INTO kitchen.category (id, slug, name, image, position) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (slug) DO UPDATE SET name = excluded.name, image = excluded.image, position = excluded.position RETURNING id`,
      [uuidv7(), c.slug, c.name, c.image, i]));
  }
  const products = new Map<string, string>();
  for (const p of seed.products) {
    products.set(p.slug, await id(
      `INSERT INTO kitchen.product (id, slug, icon, name, pantry_staple) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (slug) DO UPDATE SET icon = excluded.icon, name = excluded.name, pantry_staple = excluded.pantry_staple RETURNING id`,
      [uuidv7(), p.slug, p.icon, p.name, p.pantry_staple]));
  }
  for (const r of seed.recipes) {
    const category = categories.get(r.category);
    if (!category) throw new Error(`unknown category ${r.category}`);
    const recipeId = await id(
      `INSERT INTO kitchen.recipe (id, slug, category_id, cuisine, minutes, level, kcal, servings, image, allergens, name, protein_g, carbs_g, fat_g, published, published_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, true, now())
       ON CONFLICT (slug) DO UPDATE SET category_id = excluded.category_id, cuisine = excluded.cuisine, minutes = excluded.minutes,
         level = excluded.level, kcal = excluded.kcal, servings = excluded.servings, image = excluded.image,
         protein_g = excluded.protein_g, carbs_g = excluded.carbs_g, fat_g = excluded.fat_g,
         allergens = excluded.allergens, name = excluded.name, updated_at = now()
       RETURNING id`,
      [uuidv7(), r.slug, category, r.cuisine, r.minutes, r.level, r.kcal, r.servings, r.image, r.allergens, r.name, r.protein_g, r.carbs_g, r.fat_g]);
    await db.query('DELETE FROM kitchen.recipe_ingredient WHERE recipe_id = $1', [recipeId]);
    await db.query('DELETE FROM kitchen.recipe_step WHERE recipe_id = $1', [recipeId]);
    for (const [i, ing] of r.ingredients.entries()) {
      const product = ing.product ? products.get(ing.product) : null;
      if (ing.product && !product) throw new Error(`unknown product ${ing.product}`);
      await db.query(
        'INSERT INTO kitchen.recipe_ingredient (recipe_id, position, product_id, name, quantity, unit) VALUES ($1, $2, $3, $4, $5, $6)',
        [recipeId, i + 1, product, ing.name, ing.quantity, ing.unit]);
    }
    for (const [i, s] of r.steps.entries()) {
      await db.query(
        'INSERT INTO kitchen.recipe_step (recipe_id, position, title, body, timer_seconds) VALUES ($1, $2, $3, $4, $5)',
        [recipeId, i + 1, s.title, s.body, s.timer_seconds]);
    }
  }
  await db.query('COMMIT');
  console.log(`seeded ${seed.categories.length} categories, ${seed.products.length} products, ${seed.recipes.length} recipes`);
} catch (err) {
  await db.query('ROLLBACK');
  throw err;
} finally {
  await db.end();
}
