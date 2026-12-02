import type { Pool, PoolClient } from 'pg';
import { Fail, only } from './http.ts';
import { uuidv7 } from './ids.ts';

/** Support tickets (FR-ADM-02): type, priority, assignee, status and a history of every change. */
export const TYPES = ['recipe', 'payment', 'app', 'account', 'device', 'other'] as const;
export const STATUSES = ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'] as const;
export const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;

const text = (v: unknown, field: string, min: number, max: number) => {
  if (typeof v !== 'string' || v.trim().length < min || v.length > max) throw new Fail('VALIDATION_ERROR', { field });
  return v.trim();
};

const summary = (t: Record<string, any>) => ({
  id: t.id, number: Number(t.number), type: t.type, subject: t.subject, status: t.status, priority: t.priority,
  assignee_id: t.assignee_id, version: t.version, created_at: t.created_at, updated_at: t.updated_at,
});

export async function open(db: PoolClient, accountId: string, body: Record<string, unknown>) {
  only(body, ['type', 'subject', 'message']);
  if (!(TYPES as readonly string[]).includes(body.type as string)) throw new Fail('VALIDATION_ERROR', { field: 'type' });
  const subject = text(body.subject, 'subject', 3, 140);
  const message = text(body.message, 'message', 1, 4000);
  const id = uuidv7();
  // Payment and account issues start at high priority so the queue shows them first.
  const priority = ['payment', 'account'].includes(body.type as string) ? 'high' : 'normal';
  const t = (await db.query(
    `INSERT INTO operations.ticket (id, account_id, type, subject, priority) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [id, accountId, body.type, subject, priority])).rows[0];
  await db.query(`INSERT INTO operations.ticket_message (id, ticket_id, author_type, author_id, body) VALUES ($1, $2, 'customer', $3, $4)`,
    [uuidv7(), id, accountId, message]);
  return summary(t);
}

export async function listMine(pool: Pool, accountId: string) {
  const rows = (await pool.query('SELECT * FROM operations.ticket WHERE account_id = $1 ORDER BY updated_at DESC LIMIT 50', [accountId])).rows;
  return { items: rows.map(summary) };
}

/** A customer sees their ticket without internal notes or staff ids; staff see everything plus history. */
export async function detail(db: Pool | PoolClient, id: string, opts: { accountId?: string; staff?: boolean }) {
  const t = (await db.query('SELECT * FROM operations.ticket WHERE id = $1', [id])).rows[0];
  if (!t || (opts.accountId && t.account_id !== opts.accountId)) throw new Fail('NOT_FOUND');
  const messages = (await db.query(
    `SELECT id, author_type, author_id, body, internal, created_at FROM operations.ticket_message
      WHERE ticket_id = $1 ${opts.staff ? '' : 'AND NOT internal'} ORDER BY created_at, id`, [id])).rows;
  const base = { ...summary(t), messages: messages.map(m => opts.staff ? m : { id: m.id, author_type: m.author_type, body: m.body, created_at: m.created_at }) };
  if (!opts.staff) return base;
  const history = (await db.query('SELECT actor_id, field, old_value, new_value, created_at FROM operations.ticket_event WHERE ticket_id = $1 ORDER BY created_at, id', [id])).rows;
  return { ...base, account_id: t.account_id, history };
}

export async function customerReply(db: PoolClient, accountId: string, id: string, body: Record<string, unknown>) {
  only(body, ['message']);
  const message = text(body.message, 'message', 1, 4000);
  const t = (await db.query('SELECT * FROM operations.ticket WHERE id = $1 AND account_id = $2 FOR UPDATE', [id, accountId])).rows[0];
  if (!t) throw new Fail('NOT_FOUND');
  if (t.status === 'closed') throw new Fail('TICKET_CLOSED');
  await db.query(`INSERT INTO operations.ticket_message (id, ticket_id, author_type, author_id, body) VALUES ($1, $2, 'customer', $3, $4)`,
    [uuidv7(), id, accountId, message]);
  // A customer reply reopens a resolved ticket or one waiting on them.
  const reopen = ['waiting_customer', 'resolved'].includes(t.status);
  await db.query(`UPDATE operations.ticket SET status = CASE WHEN $2 THEN 'open' ELSE status END, version = version + 1, updated_at = now() WHERE id = $1`, [id, reopen]);
  if (reopen) await db.query(`INSERT INTO operations.ticket_event (id, ticket_id, actor_id, field, old_value, new_value) VALUES ($1, $2, $3, 'status', $4, 'open')`,
    [uuidv7(), id, accountId, t.status]);
  return detail(db, id, { accountId });
}

export async function adminList(pool: Pool, f: { status?: string; type?: string; priority?: string; assignee?: string; account?: string }, limit: number, offset: number) {
  const rows = (await pool.query(
    `SELECT * FROM operations.ticket
      WHERE ($1::text IS NULL OR status = $1) AND ($2::text IS NULL OR type = $2) AND ($3::text IS NULL OR priority = $3)
        AND ($4::uuid IS NULL OR assignee_id = $4) AND ($5::uuid IS NULL OR account_id = $5)
      ORDER BY CASE priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END, updated_at DESC, id
      LIMIT $6 OFFSET $7`,
    [f.status ?? null, f.type ?? null, f.priority ?? null, f.assignee ?? null, f.account ?? null, limit + 1, offset])).rows;
  const counts = (await pool.query(`SELECT status, count(*)::int AS n FROM operations.ticket GROUP BY status`)).rows;
  return { items: rows.slice(0, limit).map(t => ({ ...summary(t), account_id: t.account_id })), more: rows.length > limit,
    counts: Object.fromEntries(STATUSES.map(s => [s, counts.find(c => c.status === s)?.n ?? 0])) };
}

/** Staff change status, priority or assignee with optimistic locking on version; each change is recorded. */
export async function update(db: PoolClient, staffId: string, id: string, body: Record<string, unknown>) {
  only(body, ['status', 'priority', 'assignee_id', 'version']);
  if (!Number.isInteger(body.version)) throw new Fail('VALIDATION_ERROR', { field: 'version' });
  const changes: Record<string, string | null> = {};
  if (body.status !== undefined) {
    if (!(STATUSES as readonly string[]).includes(body.status as string)) throw new Fail('VALIDATION_ERROR', { field: 'status' });
    changes.status = body.status as string;
  }
  if (body.priority !== undefined) {
    if (!(PRIORITIES as readonly string[]).includes(body.priority as string)) throw new Fail('VALIDATION_ERROR', { field: 'priority' });
    changes.priority = body.priority as string;
  }
  if (body.assignee_id !== undefined) {
    if (body.assignee_id !== null && (typeof body.assignee_id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.assignee_id))) throw new Fail('VALIDATION_ERROR', { field: 'assignee_id' });
    changes.assignee_id = body.assignee_id as string | null;
  }
  if (!Object.keys(changes).length) throw new Fail('VALIDATION_ERROR', { field: 'body' });
  const t = (await db.query('SELECT * FROM operations.ticket WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!t) throw new Fail('NOT_FOUND');
  if (t.version !== body.version) throw new Fail('VERSION_CONFLICT', { current_version: t.version });
  for (const [field, value] of Object.entries(changes)) {
    if ((t[field] ?? null) === value) continue;
    await db.query(`INSERT INTO operations.ticket_event (id, ticket_id, actor_id, field, old_value, new_value) VALUES ($1, $2, $3, $4, $5, $6)`,
      [uuidv7(), id, staffId, field, t[field], value]);
  }
  await db.query(
    `UPDATE operations.ticket SET status = coalesce($2, status), priority = coalesce($3, priority),
       assignee_id = CASE WHEN $5 THEN $4::uuid ELSE assignee_id END, version = version + 1, updated_at = now() WHERE id = $1`,
    [id, changes.status ?? null, changes.priority ?? null, changes.assignee_id ?? null, 'assignee_id' in changes]);
  return detail(db, id, { staff: true });
}

export async function staffReply(db: PoolClient, staffId: string, id: string, body: Record<string, unknown>) {
  only(body, ['message', 'internal']);
  const message = text(body.message, 'message', 1, 4000);
  if (body.internal !== undefined && typeof body.internal !== 'boolean') throw new Fail('VALIDATION_ERROR', { field: 'internal' });
  const t = (await db.query('SELECT * FROM operations.ticket WHERE id = $1 FOR UPDATE', [id])).rows[0];
  if (!t) throw new Fail('NOT_FOUND');
  if (t.status === 'closed') throw new Fail('TICKET_CLOSED');
  await db.query(`INSERT INTO operations.ticket_message (id, ticket_id, author_type, author_id, body, internal) VALUES ($1, $2, 'staff', $3, $4, $5)`,
    [uuidv7(), id, staffId, message, body.internal === true]);
  // A public reply hands the ticket to the customer; it is picked up by whoever answers first.
  if (body.internal !== true) {
    await db.query(`UPDATE operations.ticket SET status = 'waiting_customer', assignee_id = coalesce(assignee_id, $2), version = version + 1, updated_at = now() WHERE id = $1`, [id, staffId]);
    if (t.status !== 'waiting_customer') await db.query(`INSERT INTO operations.ticket_event (id, ticket_id, actor_id, field, old_value, new_value) VALUES ($1, $2, $3, 'status', $4, 'waiting_customer')`,
      [uuidv7(), id, staffId, t.status]);
  } else {
    await db.query('UPDATE operations.ticket SET version = version + 1, updated_at = now() WHERE id = $1', [id]);
  }
  return detail(db, id, { staff: true });
}
