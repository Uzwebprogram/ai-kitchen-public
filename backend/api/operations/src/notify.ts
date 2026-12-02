import type { Pool, PoolClient } from 'pg';
import { Fail, only, tx } from './http.ts';
import { isLocalized, LANGS } from './i18n.ts';
import { UUID, uuidv7 } from './ids.ts';
import { CHANNELS, PURPOSES } from './waitlist.ts';

/**
 * Notifications to the waitlist (FR-ADM-06, FR-CON-01). A campaign queues one delivery per person
 * who has an active consent for its purpose and channel. The dispatcher checks consent again for
 * every delivery right before sending, so a withdrawal after queueing still stops the message.
 * Only a log adapter exists until the SMS / push / Telegram providers are chosen (D01, D04).
 */
export type Sender = (d: { account_id: string; channel: string; title: string; body: string }) => Promise<void>;
export const logSender: Sender = async d => {
  console.log(JSON.stringify({ level: 'info', msg: 'notification sent (log adapter)', account_id: d.account_id, channel: d.channel }));
};

export const AUDIENCES = ['waitlist', 'all', 'account'] as const;

/**
 * audience waitlist (default): purpose device_launch | marketing over push, sms or telegram, consent checked.
 * audience all | account: a service message in the in-app inbox (channel inbox, purpose service); account needs account_id.
 */
export async function create(db: PoolClient, staffId: string, body: Record<string, unknown>) {
  only(body, ['purpose', 'channel', 'title', 'body', 'audience', 'account_id']);
  const audience = (body.audience ?? 'waitlist') as string;
  if (!(AUDIENCES as readonly string[]).includes(audience)) throw new Fail('VALIDATION_ERROR', { field: 'audience' });
  const inbox = audience !== 'waitlist';
  if (inbox ? body.purpose !== 'service' : !(PURPOSES as readonly string[]).includes(body.purpose as string)) throw new Fail('VALIDATION_ERROR', { field: 'purpose' });
  if (inbox ? body.channel !== 'inbox' : !(CHANNELS as readonly string[]).includes(body.channel as string)) throw new Fail('VALIDATION_ERROR', { field: 'channel' });
  const target = audience === 'account' ? body.account_id : undefined;
  if (audience === 'account' ? typeof target !== 'string' || !UUID.test(target) : body.account_id !== undefined) throw new Fail('VALIDATION_ERROR', { field: 'account_id' });
  for (const f of ['title', 'body'] as const) {
    const t = body[f] as Record<string, unknown>;
    if (!isLocalized(t)) throw new Fail('VALIDATION_ERROR', { field: f });
    const lang = LANGS.find(l => typeof t[l] !== 'string' || !(t[l] as string).trim() || (t[l] as string).length > (f === 'title' ? 80 : 500));
    if (lang) throw new Fail('TRANSLATION_MISSING', { field: f, lang });
  }
  const id = uuidv7();
  await db.query(`INSERT INTO operations.notification (id, audience, purpose, channel, title, body, created_by, target_account_id) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [id, audience, body.purpose, body.channel, JSON.stringify(body.title), JSON.stringify(body.body), staffId, target ?? null]);
  if (inbox) return { id, queued: 0 };
  const queued = await db.query(
    `INSERT INTO operations.delivery (id, notification_id, account_id)
     SELECT gen_random_uuid(), $1, w.account_id FROM operations.waitlist_entry w
      WHERE w.status = 'active' AND EXISTS (SELECT 1 FROM operations.consent c WHERE c.account_id = w.account_id
            AND c.purpose = $2 AND c.channel = $3 AND c.withdrawn_at IS NULL)`, [id, body.purpose, body.channel]);
  return { id, queued: queued.rowCount ?? 0 };
}

/** Sends up to `batch` queued deliveries. Each one is locked, re-checked for consent and finished in its own transaction. */
export async function dispatch(pool: Pool, send: Sender, batch = 100) {
  const result = { sent: 0, skipped_no_consent: 0, failed: 0 };
  for (let i = 0; i < batch; i++) {
    const done = await tx(pool, async db => {
      const d = (await db.query(
        `SELECT d.id, d.account_id, d.attempts, n.purpose, n.channel, n.title, n.body, w.lang, w.status AS entry_status
           FROM operations.delivery d JOIN operations.notification n ON n.id = d.notification_id
           LEFT JOIN operations.waitlist_entry w ON w.account_id = d.account_id
          WHERE d.status = 'queued' ORDER BY d.updated_at LIMIT 1 FOR UPDATE OF d SKIP LOCKED`)).rows[0];
      if (!d) return null;
      const consent = await db.query(
        `SELECT 1 FROM operations.consent WHERE account_id = $1 AND purpose = $2 AND channel = $3 AND withdrawn_at IS NULL`,
        [d.account_id, d.purpose, d.channel]);
      let status: 'sent' | 'skipped_no_consent' | 'failed' | 'queued';
      if (!consent.rowCount || d.entry_status !== 'active') status = 'skipped_no_consent';
      else {
        const lang = (LANGS as readonly string[]).includes(d.lang) ? d.lang : 'uz';
        try {
          await send({ account_id: d.account_id, channel: d.channel, title: d.title[lang], body: d.body[lang] });
          status = 'sent';
        } catch {
          status = d.attempts + 1 >= 3 ? 'failed' : 'queued';
        }
      }
      await db.query('UPDATE operations.delivery SET status = $2, attempts = attempts + 1, updated_at = now() WHERE id = $1', [d.id, status]);
      return status;
    });
    if (done === null) break;
    if (done !== 'queued') result[done]++;
  }
  return result;
}

export async function report(pool: Pool, id: string) {
  const n = (await pool.query('SELECT id, audience, target_account_id AS account_id, purpose, channel, title, body, created_by, created_at FROM operations.notification WHERE id = $1', [id])).rows[0];
  if (!n) throw new Fail('NOT_FOUND');
  const counts = (await pool.query('SELECT status, count(*)::int AS n FROM operations.delivery WHERE notification_id = $1 GROUP BY status', [id])).rows;
  const read = (await pool.query('SELECT count(*)::int AS n FROM operations.inbox_read WHERE notification_id = $1', [id])).rows[0].n;
  return { ...n, read, deliveries: Object.fromEntries(['queued', 'sent', 'skipped_no_consent', 'failed'].map(s => [s, counts.find(c => c.status === s)?.n ?? 0])) };
}

export async function list(pool: Pool) {
  const rows = (await pool.query(
    `SELECT n.id, n.audience, n.target_account_id AS account_id, n.purpose, n.channel, n.title, n.created_by, n.created_at,
            count(d.*) FILTER (WHERE d.status = 'sent')::int AS sent, count(d.*)::int AS total
       FROM operations.notification n LEFT JOIN operations.delivery d ON d.notification_id = n.id
      GROUP BY n.id ORDER BY n.created_at DESC LIMIT 50`)).rows;
  return { items: rows };
}
