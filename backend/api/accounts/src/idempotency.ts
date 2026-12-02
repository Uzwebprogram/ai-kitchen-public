import type { Pool, PoolClient } from 'pg';
import type { Config } from './config.ts';
import { failure, type Outcome } from './errors.ts';
import { hmac, seal, unseal } from './secrets.ts';

export type Handler = (db: PoolClient) => Promise<{ outcome: Outcome; secret?: Record<string, unknown> }>;

/**
 * Runs a command once per Idempotency-Key for 24 h (template SR-GW-03): a repeat with the
 * same body returns the stored response; a different body gets 422 IDEMPOTENCY_CONFLICT.
 * Retryable outcomes (429 RATE_LIMITED, 503) are not stored, so a retry with the same key
 * really runs again. Moves to the API gateway (Redis) when the gateway exists.
 */
export async function once(pool: Pool, config: Config, route: string, key: string, request: unknown, handler: Handler): Promise<Outcome> {
  const keyHash = hmac(config.secret, 'idempotency-key', route + ':' + key);
  const fingerprint = hmac(config.secret, 'idempotency-body', JSON.stringify(request));
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 12))', [keyHash]);
    const cached = (await db.query(
      'SELECT * FROM accounts.idempotency_record WHERE route = $1 AND key_hash = $2 AND expires_at > now()',
      [route, keyHash])).rows[0];
    if (cached) {
      await db.query('COMMIT');
      if (cached.fingerprint !== fingerprint) return failure('IDEMPOTENCY_CONFLICT');
      const secret = cached.sealed ? JSON.parse(unseal(config.secret, key, cached.sealed)) : {};
      return { status: cached.status, body: { ...cached.body, ...secret } };
    }
    const { outcome, secret } = await handler(db);
    if (!outcome.retryable) {
      await db.query(
        `INSERT INTO accounts.idempotency_record (route, key_hash, fingerprint, status, body, sealed, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, now() + $7 * interval '1 second')
         ON CONFLICT (route, key_hash) DO UPDATE SET fingerprint = excluded.fingerprint, status = excluded.status,
           body = excluded.body, sealed = excluded.sealed, expires_at = excluded.expires_at`,
        [route, keyHash, fingerprint, outcome.status, outcome.body,
          secret ? seal(config.secret, key, JSON.stringify(secret)) : null, config.idempotencyTtl]);
      await db.query('COMMIT');
    } else {
      await db.query('ROLLBACK');
    }
    return secret ? { ...outcome, body: { ...outcome.body, ...secret } } : outcome;
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}
