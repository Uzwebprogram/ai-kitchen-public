import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { Fail } from './http.ts';
import { label, PLANS, type Lang } from './i18n.ts';
import { UUID, uuidv7 } from './ids.ts';

/** Free vs Premium limits from the prototype; D03 confirms them. null = unlimited. */
export const ENTITLEMENTS = {
  free: { ai_live_sessions: { limit: 5, period: 'month' }, scans: { limit: 10, period: 'month' }, resume_cooking: true, ad_free: false },
  premium: { ai_live_sessions: { limit: null, period: 'month' }, scans: { limit: null, period: 'month' }, resume_cooking: true, ad_free: true },
} as const;

export const PROVIDERS = ['app_store', 'google_play', 'test'] as const;
export type Provider = (typeof PROVIDERS)[number];
const PLAN = /^premium_(month|year)$/;

type Sub = {
  account_id: string; plan_code: string; status: string; will_renew: boolean; provider: string;
  original_transaction_id: string; current_period_end: Date; trial_end: Date | null; last_event_at: Date; version: number;
};

const hasAccess = (s: Pick<Sub, 'status' | 'current_period_end'> | undefined, now = new Date()) =>
  !!s && ['trialing', 'active'].includes(s.status) && s.current_period_end > now;

export async function plans(pool: Pool, lang: Lang) {
  const rows = (await pool.query(
    `SELECT plan_code, version, period, price_uzs, trial_days FROM commerce.plan_price WHERE active ORDER BY price_uzs`)).rows;
  return {
    currency: 'UZS',
    items: rows.map(r => ({
      code: r.plan_code, name: label(PLANS, r.plan_code, lang), period: r.period,
      price_uzs: Number(r.price_uzs), trial_days: r.trial_days, price_version: r.version,
    })),
    entitlements: ENTITLEMENTS,
  };
}

export async function subscriptionView(db: Pool | PoolClient, accountId: string, lang: Lang) {
  const s: Sub | undefined = (await db.query('SELECT * FROM commerce.subscription WHERE account_id = $1', [accountId])).rows[0];
  const premium = hasAccess(s);
  return {
    tier: premium ? 'premium' : 'free',
    subscription: s ? {
      plan_code: s.plan_code, plan_name: label(PLANS, s.plan_code, lang),
      // A lapsed period reads as expired even before the store's "expired" event arrives.
      status: premium || s.status === 'revoked' ? s.status : 'expired',
      will_renew: premium && s.will_renew, current_period_end: s.current_period_end, trial_end: s.trial_end,
      provider: s.provider, version: s.version,
    } : null,
    entitlements: premium ? ENTITLEMENTS.premium : ENTITLEMENTS.free,
  };
}

/** Starts a store purchase. Its id goes to the store as the account token so events find the account. */
export async function createPurchase(db: PoolClient, accountId: string, body: Record<string, unknown>, lang: Lang) {
  const { plan_code, provider } = body;
  if (typeof plan_code !== 'string' || !PLAN.test(plan_code)) throw new Fail('VALIDATION_ERROR', { field: 'plan_code' });
  if (typeof provider !== 'string' || !(PROVIDERS as readonly string[]).includes(provider)) throw new Fail('VALIDATION_ERROR', { field: 'provider' });
  const sub = (await db.query('SELECT status, current_period_end FROM commerce.subscription WHERE account_id = $1', [accountId])).rows[0];
  if (hasAccess(sub)) throw new Fail('ALREADY_SUBSCRIBED');
  const price = (await db.query('SELECT id, price_uzs, trial_days, period FROM commerce.plan_price WHERE plan_code = $1 AND active', [plan_code])).rows[0];
  if (!price) throw new Fail('NOT_FOUND');
  const id = uuidv7();
  await db.query(`INSERT INTO commerce.purchase (id, account_id, plan_code, price_id, provider) VALUES ($1, $2, $3, $4, $5)`,
    [id, accountId, plan_code, price.id, provider]);
  return purchaseView({ id, plan_code, provider, status: 'pending', failure_code: null, price_uzs: price.price_uzs, trial_days: price.trial_days, created_at: new Date() }, lang);
}

export function purchaseView(p: Record<string, any>, lang: Lang) {
  return {
    id: p.id, app_account_token: p.id, plan_code: p.plan_code, plan_name: label(PLANS, p.plan_code, lang),
    provider: p.provider, status: p.status, failure_code: p.failure_code ?? null,
    price_uzs: Number(p.price_uzs), trial_days: p.trial_days, created_at: p.created_at,
  };
}

export async function purchase(db: Pool, accountId: string, id: string, lang: Lang) {
  const row = (await db.query(
    `SELECT p.*, pp.price_uzs, pp.trial_days FROM commerce.purchase p JOIN commerce.plan_price pp ON pp.id = p.price_id
      WHERE p.id = $1 AND p.account_id = $2`, [id, accountId])).rows[0];
  if (!row) throw new Fail('NOT_FOUND');
  return purchaseView(row, lang);
}

/* ---------- provider events ---------- */

export const EVENT_TYPES = ['purchased', 'purchase_failed', 'renewed', 'renewal_cancelled', 'renewal_resumed', 'expired', 'refunded'] as const;
export type ProviderEvent = {
  event_id: string; type: (typeof EVENT_TYPES)[number]; occurred_at: string; original_transaction_id: string;
  app_account_token?: string; plan_code?: string; period_end?: string; trial?: boolean; failure_code?: string;
};

/** Signature header: "t=<unix seconds>,v1=<hex HMAC-SHA256 of `${t}.${raw body}`>", accepted for 5 minutes. */
export function sign(secret: string, raw: Buffer | string, t = Math.floor(Date.now() / 1000)): string {
  return `t=${t},v1=${createHmac('sha256', secret).update(`${t}.`).update(raw).digest('hex')}`;
}
export function verifySignature(secret: string, raw: Buffer, headerValue: string | undefined, toleranceSeconds = 300): boolean {
  const parts = Object.fromEntries((headerValue ?? '').split(',').map(p => p.trim().split('=') as [string, string]));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || Math.abs(Date.now() / 1000 - t) > toleranceSeconds || !/^[0-9a-f]{64}$/.test(parts.v1 ?? '')) return false;
  const want = Buffer.from(sign(secret, raw, t).split('v1=')[1], 'hex');
  const given = Buffer.from(parts.v1, 'hex');
  return want.length === given.length && timingSafeEqual(want, given);
}

const isoDate = (v: unknown) => typeof v === 'string' && !Number.isNaN(Date.parse(v)) && /^\d{4}-\d\d-\d\dT/.test(v);
export function parseEvent(body: Record<string, unknown>): ProviderEvent {
  const bad = (field: string) => new Fail('VALIDATION_ERROR', { field });
  const e = body as Partial<ProviderEvent>;
  if (typeof e.event_id !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(e.event_id)) throw bad('event_id');
  if (!EVENT_TYPES.includes(e.type as never)) throw bad('type');
  if (!isoDate(e.occurred_at)) throw bad('occurred_at');
  if (typeof e.original_transaction_id !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(e.original_transaction_id)) throw bad('original_transaction_id');
  if (e.app_account_token !== undefined && (typeof e.app_account_token !== 'string' || !UUID.test(e.app_account_token))) throw bad('app_account_token');
  if (['purchased', 'renewed'].includes(e.type!)) {
    if (typeof e.plan_code !== 'string' || !PLAN.test(e.plan_code)) throw bad('plan_code');
    if (!isoDate(e.period_end) || Date.parse(e.period_end!) <= Date.parse(e.occurred_at!)) throw bad('period_end');
  }
  if (e.trial !== undefined && typeof e.trial !== 'boolean') throw bad('trial');
  return e as ProviderEvent;
}

type Applied = { outcome: 'applied' | 'stale' | 'unmatched' | 'ignored' | 'duplicate'; account_id: string | null };

/**
 * Applies one verified provider event in one transaction (FR-PAY-01/02):
 * - the same (provider, event_id) is stored once; a repeat answers "duplicate" and changes nothing;
 * - an event older than the last applied one is recorded as "stale" and does not roll state back;
 * - an event we cannot tie to an account is kept as "unmatched" for reconciliation;
 * - access changes write EntitlementChanged to the outbox in the same transaction.
 */
export async function applyEvent(db: PoolClient, provider: Provider, e: ProviderEvent): Promise<Applied> {
  const inserted = await db.query(
    `INSERT INTO commerce.provider_event (provider, external_id, type, occurred_at, outcome, payload)
     VALUES ($1, $2, $3, $4, 'ignored', $5) ON CONFLICT DO NOTHING RETURNING external_id`,
    [provider, e.event_id, e.type, e.occurred_at, JSON.stringify(e)]);
  if (!inserted.rowCount) return { outcome: 'duplicate', account_id: null };
  const result = await decide(db, provider, e);
  await db.query('UPDATE commerce.provider_event SET outcome = $3, account_id = $4 WHERE provider = $1 AND external_id = $2',
    [provider, e.event_id, result.outcome, result.account_id]);
  return result;
}

async function decide(db: PoolClient, provider: Provider, e: ProviderEvent): Promise<Applied> {
  const at = new Date(e.occurred_at);
  const purchaseRow = e.app_account_token
    ? (await db.query('SELECT * FROM commerce.purchase WHERE id = $1 AND provider = $2 FOR UPDATE', [e.app_account_token, provider])).rows[0]
    : undefined;
  let accountId: string | null = purchaseRow?.account_id ?? null;
  if (!accountId) {
    accountId = (await db.query('SELECT account_id FROM commerce.subscription WHERE provider = $1 AND original_transaction_id = $2',
      [provider, e.original_transaction_id])).rows[0]?.account_id ?? null;
  }
  if (!accountId) return { outcome: 'unmatched', account_id: null };

  if (e.type === 'purchase_failed') {
    if (purchaseRow?.status !== 'pending') return { outcome: 'ignored', account_id: accountId };
    await db.query(`UPDATE commerce.purchase SET status = 'failed', failure_code = $2, updated_at = now() WHERE id = $1`,
      [purchaseRow.id, (e.failure_code ?? 'declined').slice(0, 40)]);
    return { outcome: 'applied', account_id: accountId };
  }

  const sub: Sub | undefined = (await db.query('SELECT * FROM commerce.subscription WHERE account_id = $1 FOR UPDATE', [accountId])).rows[0];
  if (sub && at < sub.last_event_at) return { outcome: 'stale', account_id: accountId };
  const before = hasAccess(sub);

  if (e.type === 'purchased') {
    const priceId = purchaseRow?.price_id
      ?? (await db.query('SELECT id FROM commerce.plan_price WHERE plan_code = $1 AND active', [e.plan_code])).rows[0]?.id ?? null;
    const status = e.trial ? 'trialing' : 'active';
    const periodEnd = new Date(e.period_end!);
    await db.query(
      `INSERT INTO commerce.subscription (account_id, plan_code, price_id, status, will_renew, provider, original_transaction_id,
                                          current_period_end, trial_end, last_event_at)
       VALUES ($1, $2, $3, $4, true, $5, $6, $7, $8, $9)
       ON CONFLICT (account_id) DO UPDATE SET plan_code = excluded.plan_code, price_id = excluded.price_id, status = excluded.status,
         will_renew = true, provider = excluded.provider, original_transaction_id = excluded.original_transaction_id,
         current_period_end = excluded.current_period_end, trial_end = excluded.trial_end, last_event_at = excluded.last_event_at,
         version = commerce.subscription.version + 1, updated_at = now()`,
      [accountId, e.plan_code, priceId, status, provider, e.original_transaction_id, periodEnd, e.trial ? periodEnd : null, at]);
    if (purchaseRow?.status === 'pending') {
      await db.query(`UPDATE commerce.purchase SET status = 'succeeded', original_transaction_id = $2, updated_at = now() WHERE id = $1`,
        [purchaseRow.id, e.original_transaction_id]);
    }
  } else {
    if (!sub || sub.original_transaction_id !== e.original_transaction_id) return { outcome: 'unmatched', account_id: accountId };
    const set: Record<typeof e.type, string> = {
      renewed: `status = 'active', plan_code = $3, current_period_end = $4, will_renew = true`,
      renewal_cancelled: 'will_renew = false',
      renewal_resumed: 'will_renew = true',
      expired: `status = 'expired', will_renew = false`,
      refunded: `status = 'revoked', will_renew = false`,
    };
    const params: unknown[] = [accountId, at];
    if (e.type === 'renewed') params.push(e.plan_code, new Date(e.period_end!));
    await db.query(`UPDATE commerce.subscription SET ${set[e.type]}, last_event_at = $2, version = version + 1, updated_at = now()
                     WHERE account_id = $1`, params);
  }

  const after = (await db.query('SELECT status, current_period_end, version FROM commerce.subscription WHERE account_id = $1', [accountId])).rows[0];
  if (before !== hasAccess(after)) {
    await db.query(`INSERT INTO commerce.outbox (id, type, aggregate_id, version, payload) VALUES ($1, 'EntitlementChanged', $2, $3, $4)`,
      [uuidv7(), accountId, after.version, JSON.stringify({ account_id: accountId, tier: hasAccess(after) ? 'premium' : 'free', cause: e.type, provider_event_id: e.event_id })]);
  }
  return { outcome: 'applied', account_id: accountId };
}
