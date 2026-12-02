import type pg from 'pg';
import { pick, type Lang } from './i18n.ts';
import { UUID, uuidv7 } from './ids.ts';

/**
 * Cooking sessions (FR-COOK-01..05). Kitchen holds the confirmed state; the app, the Live Gateway and
 * the assistant only propose actions. Each action carries the client's action_id (applied once) and
 * the session version it was based on (a stale one gets the confirmed state back instead).
 */
type SessionCode = 'VALIDATION_ERROR' | 'NOT_FOUND' | 'VERSION_CONFLICT' | 'SESSION_CLOSED';
export class SessionError extends Error {
  readonly code: SessionCode;
  readonly details: Record<string, unknown>;
  constructor(code: SessionCode, details: Record<string, unknown> = {}) { super(code); this.code = code; this.details = details; }
}

type Step = { position: number; title: Record<string, string>; body: Record<string, string>; timer_seconds: number | null };
type Row = {
  id: string; account_id: string; recipe_id: string; recipe_updated_at: Date; steps: Step[]; start_mode: string; status: string;
  current_step: number; completed_steps: number[]; products: string[]; version: number; created_at: Date; updated_at: Date; finished_at: Date | null;
};

export const ACTIONS = ['advance', 'back', 'go_to', 'start_timer', 'cancel_timer', 'set_products', 'pause', 'resume', 'finish', 'abandon'] as const;
type ActionType = typeof ACTIONS[number];
/** What the assistant may do on its own: move one step forward and run timers. Corrections stay with the person. */
const ASSISTANT_ACTIONS: ActionType[] = ['advance', 'start_timer'];
const SLUG = /^[a-z0-9][a-z0-9_-]{0,63}$/;

async function snapshot(db: pg.Pool | pg.PoolClient, row: Row, lang: Lang) {
  const [recipe, timers] = await Promise.all([
    db.query('SELECT slug, name, image, allergens FROM kitchen.recipe WHERE id = $1', [row.recipe_id]),
    db.query(`SELECT id, step, label, seconds, ends_at, cancelled_at, now() AS now FROM kitchen.session_timer WHERE session_id = $1 ORDER BY created_at`, [row.id]),
  ]);
  const r = recipe.rows[0];
  return {
    id: row.id,
    recipe: { id: row.recipe_id, slug: r.slug, name: pick(r.name, lang), image: r.image, allergens: r.allergens, updated_at: row.recipe_updated_at },
    status: row.status,
    start_mode: row.start_mode,
    current_step: row.current_step,
    completed_steps: row.completed_steps,
    products: row.products,
    version: row.version,
    steps: row.steps.map(s => ({ position: s.position, title: pick(s.title, lang), body: pick(s.body, lang), timer_seconds: s.timer_seconds })),
    timers: timers.rows.map(t => {
      const remaining = Math.max(0, Math.ceil((new Date(t.ends_at).getTime() - new Date(t.now).getTime()) / 1000));
      return { id: t.id, step: t.step, label: t.label, seconds: t.seconds, ends_at: t.ends_at,
        status: t.cancelled_at ? 'cancelled' : remaining === 0 ? 'expired' : 'running', remaining_seconds: t.cancelled_at ? 0 : remaining };
    }),
    created_at: row.created_at,
    updated_at: row.updated_at,
    finished_at: row.finished_at,
    server_time: timers.rows[0]?.now ?? new Date(),
  };
}

export type Snapshot = Awaited<ReturnType<typeof snapshot>>;

function check(cond: boolean, field: string): asserts cond {
  if (!cond) throw new SessionError('VALIDATION_ERROR', { field });
}

export async function start(db: pg.Pool, accountId: string, body: Record<string, unknown>, lang: Lang): Promise<{ created: boolean; session: Snapshot }> {
  const allowed = ['session_id', 'recipe_id', 'start_step', 'products'];
  const extra = Object.keys(body).find(k => !allowed.includes(k));
  check(!extra, extra ?? '');
  check(typeof body.session_id === 'string' && UUID.test(body.session_id), 'session_id');
  check(typeof body.recipe_id === 'string' && UUID.test(body.recipe_id), 'recipe_id');
  const startStep = body.start_step ?? 1;
  check(Number.isInteger(startStep) && (startStep as number) >= 1, 'start_step');
  const products = body.products ?? [];
  check(Array.isArray(products) && products.length <= 100 && products.every(p => typeof p === 'string' && SLUG.test(p)), 'products');

  // A retried create (same session_id) returns the session it made the first time.
  const existing = await load(db, body.session_id, accountId);
  if (existing) return { created: false, session: await snapshot(db, existing, lang) };

  const recipe = (await db.query('SELECT id, updated_at FROM kitchen.recipe WHERE id = $1 AND published', [body.recipe_id])).rows[0];
  if (!recipe) throw new SessionError('NOT_FOUND', { field: 'recipe_id' });
  const steps = (await db.query('SELECT position, title, body, timer_seconds FROM kitchen.recipe_step WHERE recipe_id = $1 ORDER BY position', [recipe.id])).rows as Step[];
  check(steps.some(s => s.position === startStep), 'start_step');
  const done = steps.filter(s => s.position < (startStep as number)).map(s => s.position);
  const inserted = await db.query(
    `INSERT INTO kitchen.cooking_session (id, account_id, recipe_id, recipe_updated_at, steps, start_mode, current_step, completed_steps, products)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT (id) DO NOTHING RETURNING *`,
    [body.session_id, accountId, recipe.id, recipe.updated_at, JSON.stringify(steps), startStep === 1 ? 'beginning' : 'middle', startStep, done, [...new Set(products as string[])]]);
  const row = inserted.rows[0] ?? await load(db, body.session_id, accountId);
  if (!row) throw new SessionError('VALIDATION_ERROR', { field: 'session_id' }); // the id belongs to someone else
  return { created: Boolean(inserted.rows[0]), session: await snapshot(db, row, lang) };
}

async function load(db: pg.Pool | pg.PoolClient, id: string, accountId: string, lock = false): Promise<Row | undefined> {
  return (await db.query(`SELECT * FROM kitchen.cooking_session WHERE id = $1 AND account_id = $2 ${lock ? 'FOR UPDATE' : ''}`, [id, accountId])).rows[0];
}

export async function get(db: pg.Pool, id: string, accountId: string, lang: Lang): Promise<Snapshot> {
  const row = await load(db, id, accountId);
  if (!row) throw new SessionError('NOT_FOUND');
  return snapshot(db, row, lang);
}

export async function list(db: pg.Pool, accountId: string, statuses: string[] | undefined, lang: Lang) {
  const rows = (await db.query(
    `SELECT s.id, s.recipe_id, s.status, s.current_step, jsonb_array_length(s.steps) AS step_count, s.version, s.updated_at, r.slug, r.name, r.image
       FROM kitchen.cooking_session s JOIN kitchen.recipe r ON r.id = s.recipe_id
      WHERE s.account_id = $1 AND ($2::text[] IS NULL OR s.status = ANY($2)) ORDER BY s.updated_at DESC LIMIT 20`, [accountId, statuses ?? null])).rows;
  return rows.map(r => ({ id: r.id, recipe: { id: r.recipe_id, slug: r.slug, name: pick(r.name, lang), image: r.image },
    status: r.status, current_step: r.current_step, step_count: r.step_count, version: r.version, updated_at: r.updated_at }));
}

/** Applies one action. Returns applied=false (and the current state) for an action_id seen before. */
export async function act(pool: pg.Pool, id: string, accountId: string, body: Record<string, unknown>, lang: Lang): Promise<{ applied: boolean; session: Snapshot }> {
  check(typeof body.action_id === 'string' && UUID.test(body.action_id), 'action_id');
  check(Number.isInteger(body.base_version), 'base_version');
  check(ACTIONS.includes(body.type as ActionType), 'type');
  const type = body.type as ActionType;
  const source = body.source ?? 'user';
  check(source === 'user' || source === 'assistant', 'source');
  if (source === 'assistant') check(ASSISTANT_ACTIONS.includes(type), 'type');

  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const row = await load(db, id, accountId, true);
    if (!row) throw new SessionError('NOT_FOUND');
    const seen = await db.query('SELECT 1 FROM kitchen.session_action WHERE session_id = $1 AND action_id = $2', [id, body.action_id]);
    if (seen.rowCount) {
      await db.query('COMMIT');
      return { applied: false, session: await snapshot(pool, row, lang) };
    }
    if (body.base_version !== row.version) {
      // The confirmed state wins: the client redraws from it (FR-COOK-05).
      throw new SessionError('VERSION_CONFLICT', { current_version: row.version, session: await snapshot(db, row, lang) });
    }
    const closed = row.status === 'completed' || row.status === 'abandoned';
    if (closed || (row.status === 'paused' && !['resume', 'abandon', 'cancel_timer'].includes(type)))
      throw new SessionError('SESSION_CLOSED', { status: row.status });

    const positions = row.steps.map(s => s.position);
    const last = Math.max(...positions);
    let current = row.current_step;
    let completed = new Set(row.completed_steps);
    let status = row.status;
    let products = row.products;
    const payload: Record<string, unknown> = {};

    switch (type) {
      case 'advance': {
        // The assistant names the step it means; an answer about an older step is not applied.
        if (source === 'assistant') check(body.step === current + 1, 'step');
        check(positions.includes(current + 1), 'step');
        completed.add(current);
        current += 1;
        break;
      }
      case 'back':
        check(positions.includes(current - 1), 'step');
        current -= 1;
        break;
      case 'go_to': {
        // A correction, e.g. after a wrong guess of where the person is: steps before it count as done.
        check(Number.isInteger(body.step) && positions.includes(body.step as number), 'step');
        current = body.step as number;
        completed = new Set(positions.filter(p => p < current));
        break;
      }
      case 'start_timer': {
        const step = row.steps.find(s => s.position === current)!;
        const seconds = body.seconds ?? step.timer_seconds;
        check(Number.isInteger(seconds) && (seconds as number) >= 1 && (seconds as number) <= 86400, 'seconds');
        check(body.label === undefined || (typeof body.label === 'string' && body.label.length <= 60), 'label');
        const timerId = uuidv7();
        await db.query(`INSERT INTO kitchen.session_timer (id, session_id, step, label, seconds, ends_at) VALUES ($1, $2, $3, $4, $5::int, now() + $5::int * interval '1 second')`,
          [timerId, id, current, body.label ?? null, seconds]);
        Object.assign(payload, { timer_id: timerId, seconds });
        break;
      }
      case 'cancel_timer': {
        check(typeof body.timer_id === 'string' && UUID.test(body.timer_id), 'timer_id');
        const t = await db.query('UPDATE kitchen.session_timer SET cancelled_at = now() WHERE id = $1 AND session_id = $2 AND cancelled_at IS NULL', [body.timer_id, id]);
        check(t.rowCount === 1, 'timer_id');
        payload.timer_id = body.timer_id;
        break;
      }
      case 'set_products': {
        const p = body.products;
        check(Array.isArray(p) && p.length <= 100 && p.every(s => typeof s === 'string' && SLUG.test(s)), 'products');
        products = [...new Set(p as string[])];
        break;
      }
      case 'pause': status = 'paused'; break;   // timers keep running (FR-COOK-04 default)
      case 'resume': status = 'active'; break;
      case 'finish':
        completed = new Set(positions);
        current = last;
        status = 'completed';
        break;
      case 'abandon': status = 'abandoned'; break;
    }
    if (body.step !== undefined) payload.step = body.step;

    const updated = (await db.query(
      `UPDATE kitchen.cooking_session SET current_step = $2, completed_steps = $3, status = $4, products = $5, version = version + 1, updated_at = now(),
              finished_at = CASE WHEN $4 IN ('completed', 'abandoned') THEN now() ELSE finished_at END
        WHERE id = $1 RETURNING *`, [id, current, [...completed].sort((a, b) => a - b), status, products])).rows[0] as Row;
    await db.query('INSERT INTO kitchen.session_action (session_id, action_id, type, source, payload, from_version, to_version) VALUES ($1, $2, $3, $4, $5, $6, $7)',
      [id, body.action_id, type, source, payload, row.version, updated.version]);
    if (status === 'completed') {
      await db.query('INSERT INTO kitchen.outbox (id, type, aggregate_id, payload) VALUES ($1, $2, $3, $4)', [uuidv7(), 'CookingSessionCompleted', id, {
        event_id: uuidv7(), schema_version: 1, session_id: id, account_id: accountId, recipe_id: row.recipe_id, start_mode: row.start_mode,
        started_at: row.created_at, finished_at: updated.finished_at, steps: positions.length }]);
    }
    const session = await snapshot(db, updated, lang);
    await db.query('COMMIT');
    return { applied: true, session };
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}
