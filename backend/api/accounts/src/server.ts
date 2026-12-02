import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import pg from 'pg';
import { loadConfig } from './config.ts';
import { failure, message, negotiate, Unavailable, type Outcome } from './errors.ts';
import { once } from './idempotency.ts';
import { UUID, uuidv7 } from './ids.ts';
import { InvalidGrant, Keycloak } from './keycloak.ts';
import { requestOtp, verifyOtp } from './otp.ts';
import * as profile from './profile.ts';
import { hmac, sameSecret } from './secrets.ts';

const config = loadConfig();
const pool = new pg.Pool({ connectionTimeoutMillis: 4000, max: 20 });
const keycloak = new Keycloak(config);
const PHONE = /^\+998[0-9]{9}$/;
const PURPOSES = new Set(['login']);
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
// Profile and admin routes are reached only through the API gateway, which sends this token and the verified identity.
const internalToken = process.env.INTERNAL_TOKEN ?? '';
if (internalToken.length < 32) throw new Error('INTERNAL_TOKEN must be at least 32 characters');

class BadRequest extends Error {}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  if (!(req.headers['content-type'] ?? '').startsWith('application/json')) throw new BadRequest();
  const parts: Buffer[] = [];
  let size = 0;
  for await (const part of req) {
    size += part.length;
    if (size > 8192) throw new BadRequest();
    parts.push(part);
  }
  let body: unknown;
  try { body = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { throw new BadRequest(); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequest();
  return body as Record<string, unknown>;
}

/** Exactly these string fields, each matching its check. */
function fields(body: Record<string, unknown>, spec: Record<string, (v: string) => boolean>): Record<string, string> {
  const keys = Object.keys(body);
  if (keys.length !== Object.keys(spec).length) throw new BadRequest();
  for (const [name, check] of Object.entries(spec)) {
    const value = body[name];
    if (typeof value !== 'string' || !check(value)) throw new BadRequest();
  }
  return body as Record<string, string>;
}

function idempotencyKey(req: IncomingMessage): string {
  const key = req.headers['idempotency-key'];
  if (typeof key !== 'string' || !UUID.test(key.toLowerCase())) throw new BadRequest();
  return key.toLowerCase();
}

function clientSource(req: IncomingMessage): string {
  let address = req.socket.remoteAddress ?? 'unknown';
  if (config.trustProxyHops > 0) {
    const chain = String(req.headers['x-forwarded-for'] ?? '').split(',').map(s => s.trim()).filter(Boolean);
    address = chain[chain.length - config.trustProxyHops] ?? address;
  }
  return hmac(config.secret, 'source', address);
}

async function tx<T>(work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const out = await work(db);
    await db.query('COMMIT');
    return out;
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    db.release();
  }
}

function header(req: IncomingMessage, name: string): string {
  const v = req.headers[name];
  return typeof v === 'string' ? v : '';
}

/** /v1/me/profile and /v1/admin/users*: identity from the gateway's trusted headers. */
async function profileRoutes(req: IncomingMessage, url: URL, requestId: string): Promise<Outcome> {
  if (!sameSecret(header(req, 'x-internal-token'), internalToken)) return failure('AUTH_REQUIRED');
  const path = url.pathname;
  const method = req.method ?? 'GET';
  if (path === '/v1/me/profile') {
    const account = header(req, 'x-account-id');
    if (!UUID.test(account)) return failure('AUTH_REQUIRED');
    if (method === 'GET') return profile.getOwn(pool, account);
    if (method !== 'PATCH') return failure('METHOD_NOT_ALLOWED');
    const body = await readJson(req);
    if (await profile.isBlocked(pool, account)) return failure('ACCOUNT_BLOCKED');
    return tx(db => profile.patchOwn(db, account, body));
  }
  const staff = header(req, 'x-staff-id');
  if (!UUID.test(staff)) return failure('AUTH_REQUIRED');
  const roles = header(req, 'x-staff-roles').split(',').map(r => r.trim());
  const has = (list: string[]) => roles.some(r => list.includes(r));
  if (!has(profile.STAFF.view)) return failure('FORBIDDEN');
  const pii = has(profile.STAFF.pii);
  if (path === '/v1/admin/users') {
    if (method !== 'GET') return failure('METHOD_NOT_ALLOWED');
    return profile.list(pool, url, pii);
  }
  const m = path.match(/^\/v1\/admin\/users\/([^/]+)(\/block|\/unblock)?$/);
  if (!m) return failure('NOT_FOUND');
  if (!UUID.test(m[1])) return failure('VALIDATION_ERROR', { field: 'account_id' });
  if (!m[2]) {
    if (method !== 'GET') return failure('METHOD_NOT_ALLOWED');
    return profile.detail(pool, m[1], pii);
  }
  if (method !== 'POST') return failure('METHOD_NOT_ALLOWED');
  if (!has(profile.STAFF.block)) return failure('FORBIDDEN');
  const body = await readJson(req);
  return tx(db => profile.setStatus(db, staff, m[1], m[2] === '/block', body, requestId, pii));
}

async function route(req: IncomingMessage, url: URL, requestId: string): Promise<Outcome> {
  const path = url.pathname;
  if (req.method === 'GET' && path === '/healthz') return { status: 200, body: { status: 'ok' } };
  if (req.method === 'GET' && path === '/readyz') {
    await pool.query('SELECT 1').catch(() => { throw new Unavailable('database'); });
    return { status: 200, body: { status: 'ok' } };
  }
  if (path === '/v1/me/profile' || path === '/v1/admin/users' || path.startsWith('/v1/admin/users/')) {
    try {
      return await profileRoutes(req, url, requestId);
    } catch (err) {
      if (err instanceof profile.Invalid) return failure('VALIDATION_ERROR', { field: err.field });
      throw err;
    }
  }
  const routes = ['/v1/auth/otp', '/v1/auth/otp/verify', '/v1/auth/refresh', '/v1/auth/logout'];
  if (!routes.includes(path)) return failure('NOT_FOUND');
  if (req.method !== 'POST') return failure('METHOD_NOT_ALLOWED');

  if (path === '/v1/auth/otp') {
    const key = idempotencyKey(req);
    const body = fields(await readJson(req), { phone: v => PHONE.test(v), purpose: v => PURPOSES.has(v) });
    const source = clientSource(req);
    return once(pool, config, 'otp', key, [body.phone, body.purpose],
      async db => ({ outcome: await requestOtp(db, config, body.phone, body.purpose, source) }));
  }
  if (path === '/v1/auth/otp/verify') {
    const key = idempotencyKey(req);
    const body = fields(await readJson(req), {
      challenge_id: v => UUID.test(v), code: v => /^[0-9]{4,8}$/.test(v), device_id: v => UUID.test(v),
    });
    return once(pool, config, 'otp-verify', key, [body.challenge_id, body.code, body.device_id],
      db => verifyOtp(db, config, keycloak, body.challenge_id, body.code, body.device_id));
  }
  // Refresh and logout are not cached: rotation makes a refresh single-use by itself,
  // and logout is naturally idempotent.
  const body = fields(await readJson(req), { refresh_token: v => v.length > 0 && v.length <= 8192 });
  if (path === '/v1/auth/refresh') {
    try {
      const tokens = await keycloak.refresh(body.refresh_token);
      // The new access token comes straight from Keycloak, so its subject can be trusted here.
      const sub = JSON.parse(Buffer.from(tokens.access_token.split('.')[1] ?? '', 'base64url').toString() || '{}').sub;
      if (typeof sub === 'string' && await profile.isBlocked(pool, sub)) {
        await keycloak.logout(tokens.refresh_token).catch(() => {});
        return failure('ACCOUNT_BLOCKED');
      }
      return { status: 200, body: { ...tokens } };
    } catch (err) {
      if (err instanceof InvalidGrant) return failure('AUTH_INVALID_REFRESH_TOKEN');
      throw err;
    }
  }
  await keycloak.logout(body.refresh_token);
  return { status: 204, body: null };
}

/** Keycloak or PostgreSQL unreachable, overloaded or shutting down (SQLSTATE classes 08, 53, 57). */
function dependencyDown(err: unknown): boolean {
  if (err instanceof Unavailable) return true;
  const code = String((err as { code?: unknown })?.code ?? '');
  return /^(08|53|57)/.test(code) || ['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'ENOTFOUND'].includes(code)
    || (err instanceof Error && /timeout|Connection terminated/i.test(err.message));
}

function send(res: ServerResponse, requestId: string, outcome: Outcome, lang: ReturnType<typeof negotiate>): void {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store', 'X-Request-Id': requestId, 'Content-Language': lang, Vary: 'Accept-Language' };
  if (outcome.retryAfter !== undefined) headers['Retry-After'] = String(outcome.retryAfter);
  if (outcome.body === null) { res.writeHead(outcome.status, headers).end(); return; }
  let body = outcome.body;
  if (body.error && typeof body.error === 'object') {
    const e = body.error as Record<string, unknown>;
    body = { error: { ...e, message: message(String(e.code), lang) ?? e.message, request_id: requestId } };
  }
  headers['Content-Type'] = 'application/json';
  res.writeHead(outcome.status, headers).end(JSON.stringify(body));
}

const server = http.createServer(async (req, res) => {
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && REQUEST_ID.test(incoming) ? incoming : uuidv7();
  let outcome: Outcome;
  try {
    outcome = await route(req, new URL(req.url ?? '/', 'http://localhost'), requestId);
  } catch (err) {
    if (err instanceof BadRequest) outcome = failure('VALIDATION_ERROR');
    else {
      // Never log request bodies: they carry codes and tokens.
      console.error(JSON.stringify({ level: 'error', request_id: requestId, error: err instanceof Error ? err.message : 'unknown' }));
      outcome = dependencyDown(err) ? failure('SERVICE_UNAVAILABLE') : failure('INTERNAL_ERROR');
    }
  }
  send(res, requestId, outcome, negotiate(req.headers['accept-language']));
});

// Expired OTP challenges and replay records are garbage; drop them in the background.
const sweep = setInterval(() => {
  pool.query("DELETE FROM accounts.idempotency_record WHERE expires_at < now()").catch(() => {});
  pool.query("DELETE FROM accounts.otp_challenge WHERE issued_at < now() - interval '2 days'").catch(() => {});
}, 10 * 60 * 1000);
sweep.unref();

server.listen(config.port, () => console.log(JSON.stringify({ level: 'info', msg: 'accounts listening', port: config.port })));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => server.close(() => pool.end().finally(() => process.exit(0))));
}
