import type { Pool, PoolClient } from 'pg';
import { Fail } from './http.ts';
import type { Lang } from './i18n.ts';

/**
 * The customer's in-app inbox: service messages to everyone or to this account, plus waitlist
 * campaigns that were actually delivered to them. Newest first, with read state per account.
 */
const VISIBLE = `((n.channel = 'inbox' AND (n.audience = 'all' OR n.target_account_id = $1))
   OR EXISTS (SELECT 1 FROM operations.delivery d WHERE d.notification_id = n.id AND d.account_id = $1 AND d.status = 'sent'))`;

const cursor = {
  // at keeps microseconds (a JS Date would cut them and skip rows created in the same millisecond).
  encode: (at: string, id: string) => Buffer.from(JSON.stringify([at, id])).toString('base64url'),
  decode(raw: string): [string, string] {
    try {
      const v = JSON.parse(Buffer.from(raw, 'base64url').toString());
      if (Array.isArray(v) && v.length === 2 && !Number.isNaN(Date.parse(v[0])) && /^[0-9a-f-]{36}$/.test(v[1])) return v as [string, string];
    } catch { /* fall through */ }
    throw new Fail('VALIDATION_ERROR', { field: 'cursor' });
  },
};

export async function list(pool: Pool, account: string, lang: Lang, url: URL) {
  const raw = url.searchParams.get('limit');
  const limit = raw === null ? 20 : Number(raw);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Fail('VALIDATION_ERROR', { field: 'limit' });
  const unread = url.searchParams.get('unread') === 'true';
  const args: unknown[] = [account];
  let where = VISIBLE;
  if (unread) where += ' AND r.notification_id IS NULL';
  const after = url.searchParams.get('cursor');
  if (after) {
    const [at, id] = cursor.decode(after);
    args.push(at, id);
    where += ` AND (n.created_at, n.id) < ($2::timestamptz, $3::uuid)`;
  }
  args.push(limit + 1);
  const rows = (await pool.query(
    `SELECT n.id, n.purpose, n.audience, n.title, n.body, n.created_at, to_char(n.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS cursor_at, r.read_at
       FROM operations.notification n
       LEFT JOIN operations.inbox_read r ON r.notification_id = n.id AND r.account_id = $1
      WHERE ${where} ORDER BY n.created_at DESC, n.id DESC LIMIT $${args.length}`, args)).rows;
  const page = rows.slice(0, limit);
  const count = (await pool.query(
    `SELECT count(*)::int AS n FROM operations.notification n
      WHERE ${VISIBLE} AND NOT EXISTS (SELECT 1 FROM operations.inbox_read r WHERE r.notification_id = n.id AND r.account_id = $1)`, [account])).rows[0].n;
  return {
    items: page.map(n => ({
      id: n.id, kind: n.purpose, personal: n.audience === 'account', title: n.title[lang] || n.title.uz, body: n.body[lang] || n.body.uz,
      created_at: n.created_at, read: n.read_at !== null, read_at: n.read_at,
    })),
    unread_count: count,
    next_cursor: rows.length > limit ? cursor.encode(page[page.length - 1].cursor_at, page[page.length - 1].id) : null,
  };
}

/** Marks one notification read; repeating is harmless. A notification the account cannot see is 404. */
export async function markRead(db: PoolClient, account: string, id: string) {
  const seen = await db.query(`SELECT 1 FROM operations.notification n WHERE n.id = $2 AND ${VISIBLE}`, [account, id]);
  if (!seen.rowCount) throw new Fail('NOT_FOUND');
  await db.query('INSERT INTO operations.inbox_read (account_id, notification_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [account, id]);
}

export async function markAllRead(db: PoolClient, account: string) {
  const r = await db.query(
    `INSERT INTO operations.inbox_read (account_id, notification_id)
     SELECT $1, n.id FROM operations.notification n WHERE ${VISIBLE} ON CONFLICT DO NOTHING`, [account]);
  return { marked: r.rowCount ?? 0 };
}
