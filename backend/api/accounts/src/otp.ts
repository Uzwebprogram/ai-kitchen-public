import { timingSafeEqual } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Config } from './config.ts';
import { failure, type Outcome } from './errors.ts';
import { uuidv7 } from './ids.ts';
import { hmac } from './secrets.ts';
import type { Keycloak } from './keycloak.ts';

async function lock(db: PoolClient, key: string): Promise<void> {
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 11))', [key]);
}

const wait = (seconds: number | string | null) => Math.max(1, Math.ceil(Number(seconds ?? 1)));

/** POST /v1/auth/otp. Same answer for new and existing numbers; a new code replaces the previous one. */
export async function requestOtp(db: PoolClient, config: Config, phone: string, purpose: string, source: string): Promise<Outcome> {
  const { cooldown, ttl, phonePerHour, sourcePerMinute } = config.otp;
  await lock(db, 'otp-source:' + source);
  await lock(db, 'otp-phone:' + phone);
  const recent = await db.query(
    `SELECT extract(epoch FROM max(issued_at) + $2 * interval '1 second' - now()) AS wait
       FROM accounts.otp_challenge WHERE phone = $1 AND issued_at > now() - $2 * interval '1 second'`,
    [phone, cooldown]);
  if (recent.rows[0].wait !== null) return failure('RATE_LIMITED', { scope: 'phone' }, wait(recent.rows[0].wait));
  const hourly = await db.query(
    `SELECT count(*)::int AS n, extract(epoch FROM min(issued_at) + interval '1 hour' - now()) AS wait
       FROM accounts.otp_challenge WHERE phone = $1 AND issued_at > now() - interval '1 hour'`, [phone]);
  if (hourly.rows[0].n >= phonePerHour) return failure('RATE_LIMITED', { scope: 'phone' }, wait(hourly.rows[0].wait));
  const volume = await db.query(
    `SELECT count(*)::int AS n, extract(epoch FROM min(issued_at) + interval '1 minute' - now()) AS wait
       FROM accounts.otp_challenge WHERE source_hash = $1 AND issued_at > now() - interval '1 minute'`, [source]);
  if (volume.rows[0].n >= sourcePerMinute) return failure('RATE_LIMITED', { scope: 'source' }, wait(volume.rows[0].wait));

  const id = uuidv7();
  const code = config.testSmsCode; // test adapter: no SMS is sent, the configured code is accepted
  await db.query('UPDATE accounts.otp_challenge SET closed = true WHERE phone = $1 AND NOT closed', [phone]);
  await db.query(
    `INSERT INTO accounts.otp_challenge (id, phone, purpose, source_hash, proof, expires_at)
     VALUES ($1, $2, $3, $4, $5, now() + $6 * interval '1 second')`,
    [id, phone, purpose, source, hmac(config.secret, 'otp', id + ':' + code), ttl]);
  return { status: 202, body: { challenge_id: id, expires_in_seconds: ttl, resend_after_seconds: cooldown } };
}

/**
 * POST /v1/auth/otp/verify. Consumes the code atomically, finds or creates the account,
 * then asks Keycloak for a session. If Keycloak fails, the transaction rolls back and the
 * code stays usable, so the 503 is honestly retryable.
 */
export async function verifyOtp(
  db: PoolClient, config: Config, keycloak: Keycloak,
  challengeId: string, code: string, deviceId: string,
): Promise<{ outcome: Outcome; secret?: Record<string, unknown> }> {
  const found = await db.query(
    'SELECT *, expires_at > clock_timestamp() AS active FROM accounts.otp_challenge WHERE id = $1 FOR UPDATE', [challengeId]);
  const row = found.rows[0];
  if (!row || row.closed) return { outcome: failure('AUTH_INVALID_OTP') };
  if (!row.active) return { outcome: failure('AUTH_OTP_EXPIRED') };
  if (row.attempts >= config.otp.maxAttempts) return { outcome: failure('AUTH_TOO_MANY_ATTEMPTS') };
  const expected = Buffer.from(row.proof);
  const actual = Buffer.from(hmac(config.secret, 'otp', challengeId + ':' + code));
  if (!timingSafeEqual(expected, actual)) {
    await db.query('UPDATE accounts.otp_challenge SET attempts = attempts + 1 WHERE id = $1', [challengeId]);
    // Committed even though the response is an error: wrong guesses must count.
    return { outcome: failure('AUTH_INVALID_OTP', { attempts_remaining: config.otp.maxAttempts - row.attempts - 1 }) };
  }
  await db.query('UPDATE accounts.otp_challenge SET closed = true WHERE id = $1', [challengeId]);
  const account = await db.query(
    `INSERT INTO accounts.account (id, phone, last_login_at) VALUES ($1, $2, now())
     ON CONFLICT (phone) DO UPDATE SET last_login_at = now()
     RETURNING id, status, (xmax = 0) AS created`, [uuidv7(), row.phone]);
  const accountId: string = account.rows[0].id;
  // A blocked account gets no session; the code is still spent, so it cannot be retried.
  if (account.rows[0].status === 'blocked') return { outcome: failure('ACCOUNT_BLOCKED') };
  const tokens = await keycloak.login({ sub: accountId, device_id: deviceId, amr: ['sms'] });
  return {
    outcome: { status: 200, body: { account_id: accountId, is_new_account: account.rows[0].created } },
    secret: tokens,
  };
}
