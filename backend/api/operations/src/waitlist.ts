import type { Pool, PoolClient } from 'pg';
import { Fail, only } from './http.ts';
import { uuidv7 } from './ids.ts';

/**
 * Air fryer waitlist and consent (FR-MOB-07, FR-CON-01).
 * - One entry per account: a repeat submission updates it, so reports count people, not forms.
 * - Consent is stored per purpose and channel with the text version; changing channels or
 *   unticking a purpose closes the old consent rows, and withdrawing the entry closes all of them.
 * - Sending checks consent again at delivery time (see notify.ts).
 */
export const CHANNELS = ['push', 'sms', 'telegram'] as const;
export const PURPOSES = ['device_launch', 'marketing'] as const;

export function normalizePhone(raw: unknown): string {
  if (typeof raw !== 'string') throw new Fail('VALIDATION_ERROR', { field: 'phone' });
  let digits = raw.replace(/[\s()-]/g, '');
  if (/^[0-9]{9}$/.test(digits)) digits = '+998' + digits;
  else if (/^998[0-9]{9}$/.test(digits)) digits = '+' + digits;
  if (!/^\+998[0-9]{9}$/.test(digits)) throw new Fail('VALIDATION_ERROR', { field: 'phone' });
  return digits;
}

async function currentTextVersion(db: Pool | PoolClient): Promise<string> {
  const row = (await db.query(`SELECT body->'consent'->>'text_version' AS v, body->'cities' AS cities
                                 FROM operations.cms_document WHERE key = 'device_card' AND status = 'published'`)).rows[0];
  return row?.v ?? 'v1';
}

export async function view(db: Pool | PoolClient, accountId: string) {
  const entry = (await db.query('SELECT * FROM operations.waitlist_entry WHERE account_id = $1', [accountId])).rows[0];
  const consents = (await db.query(
    `SELECT purpose, channel, text_version, granted_at FROM operations.consent WHERE account_id = $1 AND withdrawn_at IS NULL ORDER BY purpose, channel`,
    [accountId])).rows;
  return {
    joined: entry?.status === 'active',
    entry: entry ? { name: entry.name, phone: entry.phone, city: entry.city, channels: entry.channels, status: entry.status, updated_at: entry.updated_at } : null,
    consents,
  };
}

export async function join(db: PoolClient, accountId: string, body: Record<string, unknown>, lang: string) {
  only(body, ['name', 'phone', 'city', 'channels', 'device_launch_consent', 'marketing_consent', 'text_version']);
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (name.length < 1 || name.length > 80) throw new Fail('VALIDATION_ERROR', { field: 'name' });
  const phone = normalizePhone(body.phone);
  const city = typeof body.city === 'string' ? body.city.trim() : '';
  if (city.length < 2 || city.length > 40) throw new Fail('VALIDATION_ERROR', { field: 'city' });
  const channels = body.channels;
  if (!Array.isArray(channels) || !channels.length || !channels.every(c => (CHANNELS as readonly string[]).includes(c))) throw new Fail('VALIDATION_ERROR', { field: 'channels' });
  if (body.device_launch_consent !== true) throw new Fail('CONSENT_REQUIRED', { field: 'device_launch_consent' });
  if (body.marketing_consent !== undefined && typeof body.marketing_consent !== 'boolean') throw new Fail('VALIDATION_ERROR', { field: 'marketing_consent' });
  const textVersion = await currentTextVersion(db);
  if (body.text_version !== textVersion) throw new Fail('VALIDATION_ERROR', { field: 'text_version', current: textVersion });
  const chosen = [...new Set(channels as string[])].sort();

  await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', ['waitlist:' + accountId]);
  await db.query(
    `INSERT INTO operations.waitlist_entry (account_id, name, phone, city, channels, lang) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (account_id) DO UPDATE SET name = excluded.name, phone = excluded.phone, city = excluded.city, channels = excluded.channels,
       lang = excluded.lang, status = 'active', submissions = operations.waitlist_entry.submissions + 1, updated_at = now()`,
    [accountId, name, phone, city, chosen, lang]);
  const wanted = new Set<string>(chosen.map(c => 'device_launch:' + c));
  if (body.marketing_consent === true) for (const c of chosen) wanted.add('marketing:' + c);
  const active = (await db.query('SELECT id, purpose, channel, text_version FROM operations.consent WHERE account_id = $1 AND withdrawn_at IS NULL', [accountId])).rows;
  for (const row of active) {
    // A new text version needs a fresh grant; unchanged grants keep their original time.
    if (!wanted.has(`${row.purpose}:${row.channel}`) || row.text_version !== textVersion) {
      await db.query('UPDATE operations.consent SET withdrawn_at = now() WHERE id = $1', [row.id]);
    } else wanted.delete(`${row.purpose}:${row.channel}`);
  }
  for (const pc of wanted) {
    const [purpose, channel] = pc.split(':');
    await db.query('INSERT INTO operations.consent (id, account_id, purpose, channel, text_version) VALUES ($1, $2, $3, $4, $5)',
      [uuidv7(), accountId, purpose, channel, textVersion]);
  }
  return view(db, accountId);
}

/** Leaves the waitlist and withdraws every consent; queued messages are then skipped at delivery. */
export async function leave(db: PoolClient, accountId: string) {
  await db.query(`UPDATE operations.waitlist_entry SET status = 'withdrawn', updated_at = now() WHERE account_id = $1`, [accountId]);
  await db.query('UPDATE operations.consent SET withdrawn_at = now() WHERE account_id = $1 AND withdrawn_at IS NULL', [accountId]);
}

const mask = (phone: string) => phone.slice(0, 6) + '***' + phone.slice(-2);

export async function adminList(pool: Pool, filters: { city?: string; channel?: string }, limit: number, offset: number, showPhone: boolean) {
  const rows = (await pool.query(
    `SELECT account_id, name, phone, city, channels, lang, submissions, created_at, updated_at,
            EXISTS (SELECT 1 FROM operations.consent c WHERE c.account_id = w.account_id AND c.purpose = 'marketing' AND c.withdrawn_at IS NULL) AS marketing
       FROM operations.waitlist_entry w
      WHERE status = 'active' AND ($1::text IS NULL OR city = $1) AND ($2::text IS NULL OR $2 = ANY(channels))
      ORDER BY created_at DESC, account_id LIMIT $3 OFFSET $4`,
    [filters.city ?? null, filters.channel ?? null, limit + 1, offset])).rows;
  return { items: rows.slice(0, limit).map(r => ({ ...r, phone: showPhone ? r.phone : mask(r.phone) })), more: rows.length > limit };
}

export async function stats(pool: Pool) {
  const total = (await pool.query(`SELECT count(*) FILTER (WHERE status = 'active')::int AS active, count(*) FILTER (WHERE status = 'withdrawn')::int AS withdrawn,
                                          coalesce(sum(submissions) FILTER (WHERE submissions > 1), 0)::int - count(*) FILTER (WHERE submissions > 1)::int AS repeat_submissions
                                     FROM operations.waitlist_entry`)).rows[0];
  const byCity = (await pool.query(`SELECT city, count(*)::int AS n FROM operations.waitlist_entry WHERE status = 'active' GROUP BY city ORDER BY n DESC, city`)).rows;
  const byChannel = (await pool.query(`SELECT ch AS channel, count(*)::int AS n FROM operations.waitlist_entry, unnest(channels) ch WHERE status = 'active' GROUP BY ch ORDER BY n DESC`)).rows;
  const last30 = (await pool.query(`SELECT to_char(date_trunc('day', created_at AT TIME ZONE 'Asia/Tashkent'), 'YYYY-MM-DD') AS day, count(*)::int AS n
                                      FROM operations.waitlist_entry WHERE created_at > now() - interval '30 days' GROUP BY 1 ORDER BY 1`)).rows;
  return { ...total, by_city: byCity, by_channel: byChannel, joined_per_day: last30 };
}

/** Export of people with an active consent for the purpose; the purpose and filters are audited by the caller. */
export async function exportRows(db: PoolClient, purpose: string, filters: { city?: string; channel?: string }) {
  return (await db.query(
    `SELECT w.account_id, w.name, w.phone, w.city, array_agg(DISTINCT c.channel ORDER BY c.channel) AS channels, w.lang
       FROM operations.waitlist_entry w JOIN operations.consent c ON c.account_id = w.account_id AND c.withdrawn_at IS NULL AND c.purpose = $1
      WHERE w.status = 'active' AND ($2::text IS NULL OR w.city = $2) AND ($3::text IS NULL OR c.channel = $3)
      GROUP BY w.account_id ORDER BY w.created_at`, [purpose, filters.city ?? null, filters.channel ?? null])).rows;
}
