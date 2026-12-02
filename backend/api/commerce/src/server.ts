import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import pg from 'pg';
import { applyEvent, createPurchase, parseEvent, plans, purchase, subscriptionView, verifySignature, type Provider, type ProviderEvent } from './billing.ts';
import { adjust, applyReferral, entries, PURPOSES, recipeCompleted, redeem, reverse, REFERRAL_CODE, summary, entryView } from './bonus.ts';
import { caller, Fail, header, idempotencyKey, ok, once, only, parseJson, readJson, readRaw, sameSecret, tx, type Caller, type Outcome } from './http.ts';
import { ERRORS, negotiate, type ErrorCode, type Lang } from './i18n.ts';
import { UUID, uuidv7 } from './ids.ts';

/**
 * Commerce API: plans, subscription and entitlements, store purchases and provider webhooks, bonus ledger.
 * Reachable only through the API gateway (X-Internal-Token); the gateway passes the verified caller.
 * Webhooks are additionally signed by the provider; /internal routes are not exposed by the gateway.
 */
const internalToken = process.env.INTERNAL_TOKEN ?? '';
if (internalToken.length < 32) throw new Error('INTERNAL_TOKEN must be at least 32 characters');
const webhookSecrets: Partial<Record<Provider, string>> = {};
if (process.env.COMMERCE_WEBHOOK_SECRET_TEST) {
  if (process.env.COMMERCE_WEBHOOK_SECRET_TEST.length < 32) throw new Error('COMMERCE_WEBHOOK_SECRET_TEST must be at least 32 characters');
  webhookSecrets.test = process.env.COMMERCE_WEBHOOK_SECRET_TEST;
}
/** Dev/demo only: lets the app confirm a "test" store purchase itself (stands in for the store sandbox). */
const testStore = process.env.COMMERCE_TEST_STORE === 'on';
const pool = new pg.Pool({ connectionTimeoutMillis: 4000, max: 20 });
const REQUEST_ID = /^[A-Za-z0-9._-]{8,64}$/;
const ADMIN_VIEW = ['SUPER_ADMIN', 'ADMIN', 'FINANCE_MANAGER', 'SUPPORT_MANAGER'];
const ADMIN_MONEY = ['SUPER_ADMIN', 'FINANCE_MANAGER'];
const retryable = (code: ErrorCode) => ERRORS[code].retryable;

const cursor = {
  encode: (offset: number) => Buffer.from(JSON.stringify({ o: offset })).toString('base64url'),
  decode(raw: string | null): number {
    if (!raw) return 0;
    try {
      const o = JSON.parse(Buffer.from(raw, 'base64url').toString()).o;
      if (Number.isInteger(o) && o >= 0 && o < 100000) return o;
    } catch { /* fall through */ }
    throw new Fail('VALIDATION_ERROR', { field: 'cursor' });
  },
};

function requireRole(who: Caller, roles: string[]): string {
  if (!who.staffId) throw new Fail('AUTH_REQUIRED');
  if (!who.roles.some(r => roles.includes(r))) throw new Fail('FORBIDDEN');
  return who.staffId;
}
function customer(who: Caller): string {
  if (!who.accountId) throw new Fail('AUTH_REQUIRED');
  return who.accountId;
}
function points(v: unknown, field: string, allowNegative = false): number {
  if (!Number.isSafeInteger(v) || v === 0 || Math.abs(v as number) > 1_000_000 || (!allowNegative && (v as number) < 0)) throw new Fail('VALIDATION_ERROR', { field });
  return v as number;
}
function reason(v: unknown): string {
  if (typeof v !== 'string' || v.trim().length < 3 || v.length > 500) throw new Fail('VALIDATION_ERROR', { field: 'reason' });
  return v.trim();
}
async function audit(db: pg.PoolClient, actor: string, action: string, objectId: string, details: Record<string, unknown>, requestId: string) {
  await db.query(`INSERT INTO commerce.audit_log (id, actor_id, action, object_type, object_id, details, request_id)
                  VALUES ($1, $2, $3, 'account', $4, $5, $6)`, [uuidv7(), actor, action, objectId, details, requestId]);
}

async function route(req: IncomingMessage, url: URL, lang: Lang, requestId: string): Promise<Outcome> {
  const path = url.pathname;
  const method = req.method ?? 'GET';
  if (method === 'GET' && path === '/healthz') return ok({ status: 'ok' });
  if (method === 'GET' && path === '/readyz') { await pool.query('SELECT 1'); return ok({ status: 'ok' }); }
  if (!path.startsWith('/v1/') && !path.startsWith('/internal/v1/')) throw new Fail('NOT_FOUND');
  if (!sameSecret(header(req, 'x-internal-token') ?? '', internalToken)) throw new Fail('AUTH_REQUIRED');
  const who = caller(req);
  const allow = (...methods: string[]) => { if (!methods.includes(method)) throw new Fail('METHOD_NOT_ALLOWED'); };
  /** A side-effecting command under Idempotency-Key, scoped to the actor and route. */
  const command = async (actor: string, name: string, run: (db: pg.PoolClient, body: Record<string, unknown>) => Promise<Outcome>) => {
    const key = idempotencyKey(req);
    const body = await readJson(req);
    return once(pool, actor, name, key, body, db => run(db, body), retryable);
  };

  // Provider webhooks: the signature over the raw body is the authentication.
  let m = path.match(/^\/v1\/webhooks\/([a-z_]{2,20})$/);
  if (m) {
    allow('POST');
    const provider = m[1] as Provider;
    const secret = webhookSecrets[provider];
    if (!secret) throw new Fail('NOT_FOUND');
    const raw = await readRaw(req, 65536);
    if (!verifySignature(secret, raw, header(req, 'x-commerce-signature'))) throw new Fail('SIGNATURE_INVALID');
    const event = parseEvent(parseJson(raw));
    const result = await tx(pool, db => applyEvent(db, provider, event));
    return ok({ received: true, outcome: result.outcome });
  }

  if (path === '/v1/plans') { allow('GET'); return ok(await plans(pool, lang)); }

  if (path === '/v1/me/subscription') { allow('GET'); return ok(await subscriptionView(pool, customer(who), lang)); }
  if (path === '/v1/me/subscription/restore') {
    allow('POST');
    // Access belongs to the account, not the device, so restore returns the server's confirmed state.
    // Store receipt re-validation joins here with the App Store / Google Play adapters (D03).
    return ok(await subscriptionView(pool, customer(who), lang));
  }
  if (path === '/v1/me/purchases') {
    allow('POST');
    const account = customer(who);
    return command(account, 'purchase', async (db, body) => {
      only(body, ['plan_code', 'provider']);
      return ok(await createPurchase(db, account, body, lang), 201);
    });
  }
  m = path.match(/^\/v1\/me\/purchases\/([0-9a-f-]{36})(\/test-confirm)?$/);
  if (m) {
    const account = customer(who);
    if (!UUID.test(m[1])) throw new Fail('VALIDATION_ERROR', { field: 'purchase_id' });
    if (!m[2]) { allow('GET'); return ok(await purchase(pool, account, m[1], lang)); }
    allow('POST');
    if (!testStore) throw new Fail('NOT_FOUND');
    const body = await readJson(req);
    only(body, ['result']);
    if (!['succeeded', 'failed'].includes(body.result as string)) throw new Fail('VALIDATION_ERROR', { field: 'result' });
    const p = await purchase(pool, account, m[1], lang);
    if (p.provider !== 'test') throw new Fail('NOT_FOUND');
    const now = new Date();
    const end = new Date(now);
    if (p.trial_days > 0) end.setUTCDate(end.getUTCDate() + p.trial_days);
    else if (p.plan_code === 'premium_year') end.setUTCFullYear(end.getUTCFullYear() + 1);
    else end.setUTCMonth(end.getUTCMonth() + 1);
    const event: ProviderEvent = body.result === 'failed'
      ? { event_id: 'confirm-' + p.id, type: 'purchase_failed', occurred_at: now.toISOString(), original_transaction_id: 'test-' + p.id, app_account_token: p.id, failure_code: 'declined' }
      : { event_id: 'confirm-' + p.id, type: 'purchased', occurred_at: now.toISOString(), original_transaction_id: 'test-' + p.id, app_account_token: p.id,
          plan_code: p.plan_code, period_end: end.toISOString(), trial: p.trial_days > 0 };
    await tx(pool, db => applyEvent(db, 'test', event));
    return ok(await purchase(pool, account, m[1], lang));
  }

  if (path === '/v1/me/bonus') { allow('GET'); const account = customer(who); return ok(await tx(pool, db => summary(db, account))); }
  if (path === '/v1/me/bonus/entries') {
    allow('GET');
    const account = customer(who);
    const limitRaw = url.searchParams.get('limit');
    const limit = limitRaw === null ? 20 : Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) throw new Fail('VALIDATION_ERROR', { field: 'limit' });
    const offset = cursor.decode(url.searchParams.get('cursor'));
    await tx(pool, db => summary(db, account)); // opens the account (and welcome bonus) on first look
    const { items, more } = await entries(pool, account, lang, limit, offset);
    return ok({ items, next_cursor: more ? cursor.encode(offset + limit) : null });
  }
  if (path === '/v1/me/bonus/referral') {
    allow('POST');
    const account = customer(who);
    return command(account, 'referral', async (db, body) => {
      only(body, ['code']);
      const code = typeof body.code === 'string' ? body.code.trim().toUpperCase() : '';
      if (!REFERRAL_CODE.test(code)) throw new Fail('VALIDATION_ERROR', { field: 'code' });
      await applyReferral(db, account, code);
      return ok(await summary(db, account));
    });
  }
  if (path === '/v1/me/bonus/redemptions') {
    allow('POST');
    const account = customer(who);
    return command(account, 'redemption', async (db, body) => {
      only(body, ['amount', 'purpose']);
      if (!(PURPOSES as readonly string[]).includes(body.purpose as string)) throw new Fail('VALIDATION_ERROR', { field: 'purpose' });
      return ok(await redeem(db, account, points(body.amount, 'amount'), body.purpose as string, lang), 201);
    });
  }

  if (path === '/internal/v1/bonus/recipe-completed') {
    allow('POST');
    if (who.accountId || who.staffId) throw new Fail('FORBIDDEN'); // service-to-service only
    const body = await readJson(req);
    only(body, ['account_id', 'source_id']);
    if (typeof body.account_id !== 'string' || !UUID.test(body.account_id)) throw new Fail('VALIDATION_ERROR', { field: 'account_id' });
    if (typeof body.source_id !== 'string' || !UUID.test(body.source_id)) throw new Fail('VALIDATION_ERROR', { field: 'source_id' });
    return ok(await tx(pool, db => recipeCompleted(db, body.account_id as string, body.source_id as string)));
  }

  m = path.match(/^\/v1\/admin\/commerce\/accounts\/([0-9a-f-]{36})(\/.*)?$/);
  if (m) {
    const accountId = m[1];
    if (!UUID.test(accountId)) throw new Fail('VALIDATION_ERROR', { field: 'account_id' });
    const rest = m[2] ?? '';
    if (rest === '') {
      allow('GET');
      requireRole(who, ADMIN_VIEW);
      const bonus = (await pool.query('SELECT balance, referral_code, referred_by FROM commerce.bonus_account WHERE account_id = $1', [accountId])).rows[0];
      const recent = (await pool.query('SELECT * FROM commerce.bonus_entry WHERE account_id = $1 ORDER BY created_at DESC, id DESC LIMIT 20', [accountId])).rows;
      const events = (await pool.query(
        'SELECT provider, external_id, type, occurred_at, outcome FROM commerce.provider_event WHERE account_id = $1 ORDER BY occurred_at DESC LIMIT 20', [accountId])).rows;
      const purchases = (await pool.query(
        'SELECT id, plan_code, provider, status, failure_code, created_at FROM commerce.purchase WHERE account_id = $1 ORDER BY created_at DESC LIMIT 20', [accountId])).rows;
      return ok({
        account_id: accountId, ...(await subscriptionView(pool, accountId, lang)),
        bonus: bonus ? { balance: Number(bonus.balance), referral_code: bonus.referral_code, referred_by: bonus.referred_by, entries: recent.map(e => ({ ...entryView(e, lang), reason: e.reason, actor_id: e.actor_id })) } : null,
        purchases, provider_events: events,
      });
    }
    if (rest === '/bonus-adjustments') {
      allow('POST');
      const staff = requireRole(who, ADMIN_MONEY);
      return command(staff, 'bonus-adjustment:' + accountId, async (db, body) => {
        only(body, ['amount', 'reason']);
        const amount = points(body.amount, 'amount', true);
        const why = reason(body.reason);
        const result = await adjust(db, accountId, amount, why, staff, lang);
        await audit(db, staff, 'bonus.adjust', accountId, { amount, reason: why, entry_id: result.entry.id, roles: who.roles }, requestId);
        return ok(result, 201);
      });
    }
    const r = rest.match(/^\/bonus-entries\/([0-9a-f-]{36})\/reversal$/);
    if (r) {
      allow('POST');
      const staff = requireRole(who, ADMIN_MONEY);
      if (!UUID.test(r[1])) throw new Fail('VALIDATION_ERROR', { field: 'entry_id' });
      return command(staff, 'bonus-reversal:' + r[1], async (db, body) => {
        only(body, ['reason']);
        const why = reason(body.reason);
        const result = await reverse(db, accountId, r[1], why, staff, lang);
        await audit(db, staff, 'bonus.reverse', accountId, { entry_id: r[1], reversal_id: result.entry.id, reason: why, roles: who.roles }, requestId);
        return ok(result, 201);
      });
    }
  }
  throw new Fail('NOT_FOUND');
}

function send(res: ServerResponse, requestId: string, lang: Lang, outcome: Outcome): void {
  const headers: Record<string, string> = { 'X-Request-Id': requestId, 'Cache-Control': 'no-store', Vary: 'Accept-Language', 'Content-Language': lang };
  if (outcome.status === 204) { res.writeHead(204, headers).end(); return; }
  headers['Content-Type'] = 'application/json';
  if (outcome.error) {
    const e = ERRORS[outcome.error];
    res.writeHead(e.status, headers).end(JSON.stringify({
      error: { code: outcome.error, message: e.message[lang], details: outcome.details ?? {}, request_id: requestId, retryable: e.retryable },
    }));
    return;
  }
  res.writeHead(outcome.status, headers).end(JSON.stringify(outcome.body ?? null));
}

const server = http.createServer(async (req, res) => {
  const incoming = header(req, 'x-request-id');
  const requestId = incoming && REQUEST_ID.test(incoming) ? incoming : uuidv7();
  const lang = negotiate(req.headers['accept-language']);
  let outcome: Outcome;
  try {
    outcome = await route(req, new URL(req.url ?? '/', 'http://localhost'), lang, requestId);
  } catch (err) {
    if (err instanceof Fail) outcome = { status: 0, error: err.code, details: err.details };
    else {
      console.error(JSON.stringify({ level: 'error', request_id: requestId, error: err instanceof Error ? err.message : 'unknown' }));
      const code = String((err as { code?: unknown })?.code ?? '');
      const down = /^(08|53|57|40)/.test(code) || ['ECONNREFUSED', 'ETIMEDOUT'].includes(code) || /timeout|terminated/i.test(String(err));
      outcome = { status: 0, error: down ? 'SERVICE_UNAVAILABLE' : 'INTERNAL_ERROR' };
    }
  }
  send(res, requestId, lang, outcome);
});

const port = Number(process.env.PORT ?? 3300);
server.listen(port, () => console.log(JSON.stringify({ level: 'info', msg: 'commerce listening', port, test_store: testStore })));
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => server.close(() => pool.end().finally(() => process.exit(0))));
}
