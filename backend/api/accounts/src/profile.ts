import type { Pool, PoolClient } from 'pg';
import { failure, type Outcome } from './errors.ts';
import { uuidv7 } from './ids.ts';

/**
 * The customer's own profile (name, cooking experience, goals, diet, allergies) and the staff view of
 * customer accounts (FR-ADM-02). Choices are stable codes, so they survive a language switch; allergy
 * codes are Kitchen's recipe allergen codes, so the app can pass them straight to the catalog filter.
 */
export const EXPERIENCE = ['new', 'mid', 'pro'] as const;
export const GOALS = ['quick', 'healthy', 'family', 'weight'] as const;
export const DIET = ['veg', 'meatless', 'lowsugar', 'mild'] as const;
export const ALLERGIES = ['gluten', 'egg', 'nuts', 'milk', 'fish', 'soy', 'sesame'] as const;

export const STAFF = {
  view: ['SUPER_ADMIN', 'ADMIN', 'PRODUCT_MANAGER', 'FINANCE_MANAGER', 'SUPPORT_MANAGER', 'VIEWER'],
  pii: ['SUPER_ADMIN', 'ADMIN'],
  block: ['SUPER_ADMIN', 'ADMIN'],
};

export class Invalid extends Error {
  readonly field: string;
  constructor(field: string) { super(field); this.field = field; }
}

function own(row: Record<string, any>) {
  return {
    account_id: row.id, phone: row.phone, name: row.display_name, experience: row.experience,
    goals: row.goals, diet: row.diet, allergies: row.allergies, version: row.profile_version,
    created_at: row.created_at, updated_at: row.updated_at,
  };
}

export async function getOwn(pool: Pool, accountId: string): Promise<Outcome> {
  const row = (await pool.query('SELECT * FROM accounts.account WHERE id = $1', [accountId])).rows[0];
  if (!row) return failure('NOT_FOUND');
  return { status: 200, body: own(row) };
}

function codes(body: Record<string, unknown>, field: string, allowed: readonly string[]): string[] | undefined {
  const v = body[field];
  if (v === undefined) return undefined;
  if (!Array.isArray(v) || v.length > allowed.length || !v.every(x => typeof x === 'string' && allowed.includes(x))) throw new Invalid(field);
  return [...new Set(v as string[])].sort();
}

/** PATCH /v1/me/profile: any subset of name, experience, goals, diet, allergies; base_version optional (409 on mismatch). */
export async function patchOwn(db: PoolClient, accountId: string, body: Record<string, unknown>): Promise<Outcome> {
  const allowed = ['name', 'experience', 'goals', 'diet', 'allergies', 'base_version'];
  const extra = Object.keys(body).find(k => !allowed.includes(k));
  if (extra) throw new Invalid(extra);
  const changes: Record<string, unknown> = {};
  if (body.name !== undefined) {
    if (body.name !== null && typeof body.name !== 'string') throw new Invalid('name');
    const name = typeof body.name === 'string' ? body.name.normalize('NFC').replace(/\s+/g, ' ').trim() : null;
    if (name !== null && (name.length < 1 || name.length > 60 || /[\u0000-\u001f<>]/.test(name))) throw new Invalid('name');
    changes.display_name = name;
  }
  if (body.experience !== undefined) {
    if (!(EXPERIENCE as readonly unknown[]).includes(body.experience)) throw new Invalid('experience');
    changes.experience = body.experience;
  }
  for (const [field, list] of [['goals', GOALS], ['diet', DIET], ['allergies', ALLERGIES]] as const) {
    const v = codes(body, field, list);
    if (v !== undefined) changes[field] = v;
  }
  if (body.base_version !== undefined && (!Number.isInteger(body.base_version) || (body.base_version as number) < 0)) throw new Invalid('base_version');
  const row = (await db.query('SELECT * FROM accounts.account WHERE id = $1 FOR UPDATE', [accountId])).rows[0];
  if (!row) return failure('NOT_FOUND');
  if (body.base_version !== undefined && body.base_version !== row.profile_version) {
    return failure('VERSION_CONFLICT', { current_version: row.profile_version, profile: own(row) });
  }
  const cols = Object.keys(changes);
  if (!cols.length) return { status: 200, body: own(row) };
  const sets = cols.map((c, i) => `${c} = $${i + 2}`).join(', ');
  const updated = (await db.query(
    `UPDATE accounts.account SET ${sets}, profile_version = profile_version + 1, updated_at = now() WHERE id = $1 RETURNING *`,
    [accountId, ...cols.map(c => changes[c])])).rows[0];
  return { status: 200, body: own(updated) };
}

/* ---------- staff ---------- */

export function maskPhone(phone: string): string {
  return phone.slice(0, 6) + '*****' + phone.slice(-2);
}

function staffView(row: Record<string, any>, pii: boolean) {
  return {
    account_id: row.id, phone: pii ? row.phone : maskPhone(row.phone), name: row.display_name, status: row.status,
    status_reason: row.status_reason, status_changed_at: row.status_changed_at, created_at: row.created_at,
    last_login_at: row.last_login_at,
  };
}

const cursor = {
  // cursor_at keeps microseconds: a JS Date would cut them and skip rows created in the same millisecond.
  encode: (row: { cursor_at: string; id: string }) => Buffer.from(JSON.stringify([row.cursor_at, row.id])).toString('base64url'),
  decode(raw: string): [string, string] {
    try {
      const v = JSON.parse(Buffer.from(raw, 'base64url').toString());
      if (Array.isArray(v) && v.length === 2 && !Number.isNaN(Date.parse(v[0])) && /^[0-9a-f-]{36}$/.test(v[1])) return v as [string, string];
    } catch { /* fall through */ }
    throw new Invalid('cursor');
  },
};

/** GET /v1/admin/users?q=&status=&limit=&cursor=. q matches a phone (digits, partial) or a name (case-insensitive). */
export async function list(pool: Pool, url: URL, pii: boolean): Promise<Outcome> {
  const q = (url.searchParams.get('q') ?? '').trim();
  const status = url.searchParams.get('status');
  const rawLimit = url.searchParams.get('limit');
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Invalid('limit');
  if (status !== null && status !== '' && status !== 'active' && status !== 'blocked') throw new Invalid('status');
  if (q.length > 60) throw new Invalid('q');
  const where: string[] = [];
  const args: unknown[] = [];
  const add = (sql: string, v: unknown) => { args.push(v); where.push(sql.replace('?', `$${args.length}`)); };
  if (status) add('status = ?', status);
  if (q) {
    const digits = q.replace(/[^0-9]/g, '');
    // Without the right to see phones, only a full number finds a person, so masked digits cannot be guessed piece by piece.
    if (digits.length >= 4 && (pii || digits.length >= 9)) {
      if (pii) add("phone LIKE '%' || ? || '%'", digits);
      else add('phone = ?', '+998' + digits.slice(-9));
    } else {
      add("display_name ILIKE '%' || ? || '%'", q.replace(/[\\%_]/g, m => '\\' + m));
    }
  }
  const after = url.searchParams.get('cursor');
  if (after) {
    const [at, id] = cursor.decode(after);
    args.push(at, id);
    where.push(`(created_at, id) < ($${args.length - 1}::timestamptz, $${args.length}::uuid)`);
  }
  args.push(limit + 1);
  const rows = (await pool.query(
    `SELECT *, to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at FROM accounts.account ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY created_at DESC, id DESC LIMIT $${args.length}`, args)).rows;
  const page = rows.slice(0, limit);
  const total = (await pool.query(
    `SELECT count(*)::int AS n FROM accounts.account ${where.length && !after ? 'WHERE ' + where.join(' AND ') : ''}`,
    after ? [] : args.slice(0, -1))).rows[0].n;
  return {
    status: 200,
    body: { items: page.map(r => staffView(r, pii)), next_cursor: rows.length > limit ? cursor.encode(page[page.length - 1]) : null, ...(after ? {} : { total }) },
  };
}

/** GET /v1/admin/users/{id}: account, profile and the last staff actions on it. */
export async function detail(pool: Pool, accountId: string, pii: boolean): Promise<Outcome> {
  const row = (await pool.query('SELECT * FROM accounts.account WHERE id = $1', [accountId])).rows[0];
  if (!row) return failure('NOT_FOUND');
  const history = (await pool.query(
    'SELECT action, actor_id, details, created_at FROM accounts.audit_log WHERE account_id = $1 ORDER BY created_at DESC LIMIT 20', [accountId])).rows;
  return {
    status: 200,
    body: {
      ...staffView(row, pii),
      profile: { experience: row.experience, goals: row.goals, diet: row.diet, allergies: row.allergies, version: row.profile_version, updated_at: row.updated_at },
      history,
    },
  };
}

/** POST /v1/admin/users/{id}/block | unblock {reason}. Repeating the same change is a no-op that still answers 200. */
export async function setStatus(db: PoolClient, staffId: string, accountId: string, block: boolean, body: Record<string, unknown>,
  requestId: string, pii: boolean): Promise<Outcome> {
  const extra = Object.keys(body).find(k => k !== 'reason');
  if (extra) throw new Invalid(extra);
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 3 || reason.length > 500) throw new Invalid('reason');
  const row = (await db.query('SELECT * FROM accounts.account WHERE id = $1 FOR UPDATE', [accountId])).rows[0];
  if (!row) return failure('NOT_FOUND');
  const target = block ? 'blocked' : 'active';
  if (row.status === target) return { status: 200, body: staffView(row, pii) };
  const updated = (await db.query(
    `UPDATE accounts.account SET status = $2, status_reason = $3, status_changed_at = now(), updated_at = now() WHERE id = $1 RETURNING *`,
    [accountId, target, reason])).rows[0];
  await db.query('INSERT INTO accounts.audit_log (id, actor_id, action, account_id, details, request_id) VALUES ($1, $2, $3, $4, $5, $6)',
    [uuidv7(), staffId, block ? 'account.block' : 'account.unblock', accountId, { reason }, requestId]);
  return { status: 200, body: staffView(updated, pii) };
}

export async function isBlocked(pool: Pool | PoolClient, accountId: string): Promise<boolean> {
  return (await pool.query("SELECT 1 FROM accounts.account WHERE id = $1 AND status = 'blocked'", [accountId])).rowCount === 1;
}
