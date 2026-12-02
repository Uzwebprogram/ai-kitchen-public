import type pg from 'pg';
import { nutrition } from './catalog.ts';
import { pick, type Lang } from './i18n.ts';

/** Days are Tashkent days (UTC+5, no daylight saving), like the rest of the product's reports. */
const TZ = 'Asia/Tashkent';
const OFFSET_MS = 5 * 3600_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_DAYS = 62;

export const today = () => new Date(Date.now() + OFFSET_MS).toISOString().slice(0, 10);
const addDays = (day: string, n: number) => new Date(Date.parse(day + 'T00:00:00Z') + n * 86400_000).toISOString().slice(0, 10);
export const isDay = (v: string) => DAY.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z')) && new Date(v + 'T00:00:00Z').toISOString().startsWith(v);
export const span = (from: string, to: string) => Math.round((Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400_000) + 1;
export const defaultFrom = (to: string) => addDays(to, -13);

type Totals = { kcal: number; protein_g: number; carbs_g: number; fat_g: number };
const zero = (): Totals => ({ kcal: 0, protein_g: 0, carbs_g: 0, fat_g: 0 });
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Food diary from completed cooking sessions: one entry per day in [from, to] (empty days included),
 * each with the dishes cooked and the sum of their per-serving nutrition (what one person ate).
 */
export async function diary(db: pg.Pool, accountId: string, from: string, to: string, lang: Lang) {
  const rows = (await db.query(
    `SELECT s.id, s.finished_at, to_char(s.finished_at AT TIME ZONE '${TZ}', 'YYYY-MM-DD') AS day,
            r.slug, r.name, r.image, r.kcal, r.protein_g, r.carbs_g, r.fat_g, r.servings
       FROM kitchen.cooking_session s JOIN kitchen.recipe r ON r.id = s.recipe_id
      WHERE s.account_id = $1 AND s.status = 'completed'
        AND s.finished_at >= ($2::date::timestamp AT TIME ZONE '${TZ}')
        AND s.finished_at <  (($3::date + 1)::timestamp AT TIME ZONE '${TZ}')
      ORDER BY s.finished_at`, [accountId, from, to])).rows;

  const days = new Map<string, { date: string; totals: Totals; dishes: unknown[] }>();
  for (let d = from; d <= to; d = addDays(d, 1)) days.set(d, { date: d, totals: zero(), dishes: [] });
  for (const r of rows) {
    const day = days.get(r.day);
    if (!day) continue;
    const n = nutrition(r);
    day.dishes.push({ session_id: r.id, finished_at: r.finished_at, recipe: { slug: r.slug, name: pick(r.name, lang), image: r.image, servings: r.servings }, nutrition: n });
    day.totals.kcal += n.kcal ?? 0;
    day.totals.protein_g = round1(day.totals.protein_g + (n.protein_g ?? 0));
    day.totals.carbs_g = round1(day.totals.carbs_g + (n.carbs_g ?? 0));
    day.totals.fat_g = round1(day.totals.fat_g + (n.fat_g ?? 0));
  }
  return { from, to, per: 'serving', days: [...days.values()] };
}
