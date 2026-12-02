import { createHash, timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import type { Pool, PoolClient } from 'pg';
import type { ErrorCode } from './i18n.ts';
import { UUID } from './ids.ts';

export type Outcome = { status: number; body?: unknown; error?: ErrorCode; details?: Record<string, unknown> };
export type Caller = { accountId: string | null; staffId: string | null; roles: string[] };

export class Fail extends Error {
  readonly code: ErrorCode;
  readonly details: Record<string, unknown>;
  constructor(code: ErrorCode, details: Record<string, unknown> = {}) { super(code); this.code = code; this.details = details; }
}
export const ok = (body: unknown, status = 200): Outcome => ({ status, body });

export function header(req: IncomingMessage, name: string): string | undefined {
  const v = req.headers[name];
  return typeof v === 'string' ? v : undefined;
}

export function sameSecret(given: string, want: string): boolean {
  const a = Buffer.from(given), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function caller(req: IncomingMessage): Caller {
  const account = header(req, 'x-account-id');
  const staff = header(req, 'x-staff-id');
  return {
    accountId: account && UUID.test(account) ? account : null,
    staffId: staff && UUID.test(staff) ? staff : null,
    roles: staff ? (header(req, 'x-staff-roles') ?? '').split(',').map(s => s.trim()).filter(Boolean) : [],
  };
}

export async function readRaw(req: IncomingMessage, max = 16384): Promise<Buffer> {
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > max) throw new Fail('VALIDATION_ERROR', { field: 'body' });
    parts.push(part);
  }
  return Buffer.concat(parts);
}

export function parseJson(raw: Buffer): Record<string, unknown> {
  try {
    const body = JSON.parse(raw.toString('utf8'));
    if (body && typeof body === 'object' && !Array.isArray(body)) return body;
  } catch { /* fall through */ }
  throw new Fail('VALIDATION_ERROR', { field: 'body' });
}

export async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!(header(req, 'content-type') ?? '').startsWith('application/json')) throw new Fail('VALIDATION_ERROR', { field: 'content-type' });
  return parseJson(await readRaw(req));
}

/** Rejects unknown fields so typos do not pass silently. */
export function only(body: Record<string, unknown>, allowed: string[]): void {
  const extra = Object.keys(body).find(k => !allowed.includes(k));
  if (extra) throw new Fail('VALIDATION_ERROR', { field: extra });
}

export async function tx<T>(pool: Pool, work: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}

const KEY = /^[A-Za-z0-9_-]{8,64}$/;
export function idempotencyKey(req: IncomingMessage): string {
  const key = header(req, 'idempotency-key');
  if (!key || !KEY.test(key)) throw new Fail('VALIDATION_ERROR', { field: 'Idempotency-Key' });
  return key;
}

/**
 * Runs a command once per (actor, route, Idempotency-Key) for 24 h, in one transaction with its
 * effect. A repeat with the same body replays the stored outcome; another body gets 422.
 * Non-retryable failures (e.g. 409 INSUFFICIENT_BALANCE) are stored too, so a repeat answers the
 * same; their partial writes are rolled back to a savepoint first. Retryable failures are not stored.
 */
export async function once(pool: Pool, actor: string, route: string, key: string, request: unknown,
  handler: (db: PoolClient) => Promise<Outcome>, retryable: (code: ErrorCode) => boolean): Promise<Outcome> {
  const fingerprint = createHash('sha256').update(JSON.stringify(request)).digest('hex');
  return tx(pool, async db => {
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 7))', [`${actor}:${route}:${key}`]);
    const cached = (await db.query(
      'SELECT fingerprint, status, body FROM operations.idempotency_record WHERE actor_id = $1 AND route = $2 AND key = $3 AND expires_at > now()',
      [actor, route, key])).rows[0];
    if (cached) {
      if (cached.fingerprint !== fingerprint) return { status: 422, error: 'IDEMPOTENCY_CONFLICT' };
      const b = cached.body;
      return b && typeof b === 'object' && '$error' in b ? { status: cached.status, error: b.$error, details: b.details } : { status: cached.status, body: b };
    }
    await db.query('SAVEPOINT command');
    let outcome: Outcome;
    try {
      outcome = await handler(db);
    } catch (err) {
      if (!(err instanceof Fail) || retryable(err.code)) throw err;
      await db.query('ROLLBACK TO SAVEPOINT command');
      outcome = { status: 0, error: err.code, details: err.details };
    }
    const stored = outcome.error ? { $error: outcome.error, details: outcome.details ?? {} } : outcome.body ?? null;
    await db.query(
      `INSERT INTO operations.idempotency_record (actor_id, route, key, fingerprint, status, body, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, now() + interval '24 hours')
       ON CONFLICT (actor_id, route, key) DO UPDATE SET fingerprint = excluded.fingerprint, status = excluded.status,
         body = excluded.body, expires_at = excluded.expires_at`,
      [actor, route, key, fingerprint, outcome.status, JSON.stringify(stored)]);
    return outcome;
  });
}
