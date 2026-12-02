import net from 'node:net';
// Commerce against real PostgreSQL (npm run migrate first, then run with the commerce_app role).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import pg from 'pg';
import { sign } from '../src/billing.ts';
/** A port the OS says is free right now (a fixed random range can hit an ephemeral port already in use). */
const freePort = () => new Promise<string>(ok => { const s = net.createServer().listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(String(p))); }); });

const TOKEN = randomUUID() + randomUUID();
const SECRET = randomUUID() + randomUUID();
const port = await freePort();
const base = `http://127.0.0.1:${port}`;
const db = new pg.Pool();
let child: ReturnType<typeof spawn>;

before(async () => {
  child = spawn(process.execPath, ['src/server.ts'], {
    env: { ...process.env, PORT: port, INTERNAL_TOKEN: TOKEN, COMMERCE_WEBHOOK_SECRET_TEST: SECRET, COMMERCE_TEST_STORE: 'on' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base + '/healthz')).ok) break; } catch { await wait(100); } }
});
after(async () => { child.kill(); await db.end(); });

type Opts = { lang?: string; account?: string; staff?: [string, string]; method?: string; body?: unknown; key?: string | null; token?: string | null; headers?: Record<string, string>; raw?: string };
async function call(path: string, o: Opts = {}) {
  const headers: Record<string, string> = { 'Accept-Language': o.lang ?? 'en', ...o.headers };
  if (o.token !== null) headers['X-Internal-Token'] = o.token ?? TOKEN;
  if (o.account) headers['X-Account-Id'] = o.account;
  if (o.staff) { headers['X-Staff-Id'] = o.staff[0]; headers['X-Staff-Roles'] = o.staff[1]; }
  if (o.body !== undefined || o.raw !== undefined) headers['Content-Type'] = 'application/json';
  if (o.body !== undefined && o.key !== null) headers['Idempotency-Key'] = o.key ?? randomUUID();
  const r = await fetch(base + path, { method: o.method ?? (o.body !== undefined || o.raw !== undefined ? 'POST' : 'GET'), headers, body: o.raw ?? (o.body === undefined ? undefined : JSON.stringify(o.body)) });
  const text = await r.text();
  return { status: r.status, headers: r.headers, body: text ? JSON.parse(text) : null };
}

let seq = 0;
function webhook(event: Record<string, unknown>, secret = SECRET) {
  const raw = JSON.stringify({ event_id: `evt-${Date.now()}-${seq++}`, ...event });
  return call('/v1/webhooks/test', { raw, headers: { 'X-Commerce-Signature': sign(secret, raw) } });
}
const iso = (offsetDays: number) => new Date(Date.now() + offsetDays * 86400000).toISOString();

test('only gateway calls; plans are public and localised', async () => {
  assert.equal((await call('/v1/plans', { token: null })).status, 401);
  const ru = await call('/v1/plans', { lang: 'ru' });
  assert.equal(ru.status, 200);
  assert.equal(ru.body.currency, 'UZS');
  const year = ru.body.items.find((p: any) => p.code === 'premium_year');
  assert.deepEqual([year.name, year.price_uzs, year.trial_days, year.period], ['Premium · Год', 399000, 7, 'year']);
  assert.equal(ru.body.entitlements.free.ai_live_sessions.limit, 5);
  assert.equal(ru.body.entitlements.premium.scans.limit, null);
  assert.equal((await call('/v1/me/subscription')).status, 401);
});

test('purchase: Idempotency-Key required, replayed, 422 on another body', async () => {
  const account = randomUUID();
  const missing = await call('/v1/me/purchases', { account, body: { plan_code: 'premium_month', provider: 'test' }, key: null });
  assert.equal(missing.status, 400);
  assert.equal(missing.body.error.details.field, 'Idempotency-Key');
  const key = randomUUID();
  const a = await call('/v1/me/purchases', { account, body: { plan_code: 'premium_month', provider: 'test' }, key });
  assert.equal(a.status, 201);
  assert.equal(a.body.status, 'pending');
  assert.equal(a.body.app_account_token, a.body.id);
  const b = await call('/v1/me/purchases', { account, body: { plan_code: 'premium_month', provider: 'test' }, key });
  assert.equal(b.body.id, a.body.id);
  const c = await call('/v1/me/purchases', { account, body: { plan_code: 'premium_year', provider: 'test' }, key });
  assert.equal(c.status, 422);
  assert.equal(c.body.error.code, 'IDEMPOTENCY_CONFLICT');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM commerce.purchase WHERE account_id = $1', [account])).rows[0].n, 1);
  assert.equal((await call(`/v1/me/purchases/${a.body.id}`, { account: randomUUID() })).status, 404, 'other accounts cannot see it');
});

test('webhooks: signature, duplicates, out-of-order events, cancel, refund', async () => {
  const account = randomUUID();
  const p = await call('/v1/me/purchases', { account, body: { plan_code: 'premium_year', provider: 'test' } });
  const otid = 'otx-' + randomUUID();
  const purchased = { type: 'purchased', occurred_at: iso(0), original_transaction_id: otid, app_account_token: p.body.id, plan_code: 'premium_year', period_end: iso(7), trial: true };

  const forged = await webhook(purchased, 'x'.repeat(64));
  assert.equal(forged.status, 401);
  assert.equal(forged.body.error.code, 'SIGNATURE_INVALID');
  const stale = JSON.stringify({ event_id: 'old', ...purchased });
  assert.equal((await call('/v1/webhooks/test', { raw: stale, headers: { 'X-Commerce-Signature': sign(SECRET, stale, Math.floor(Date.now() / 1000) - 600) } })).status, 401);
  assert.equal((await call('/v1/webhooks/app_store', { raw: '{}' })).status, 404, 'providers without an adapter are off');

  const raw = JSON.stringify({ event_id: 'evt-' + randomUUID(), ...purchased });
  const first = await call('/v1/webhooks/test', { raw, headers: { 'X-Commerce-Signature': sign(SECRET, raw) } });
  assert.deepEqual(first.body, { received: true, outcome: 'applied' });
  const again = await call('/v1/webhooks/test', { raw, headers: { 'X-Commerce-Signature': sign(SECRET, raw) } });
  assert.equal(again.body.outcome, 'duplicate');

  let s = await call('/v1/me/subscription', { account, lang: 'uz' });
  assert.equal(s.body.tier, 'premium');
  assert.equal(s.body.subscription.status, 'trialing');
  assert.equal(s.body.subscription.plan_name, 'Premium · Yillik');
  assert.equal(s.body.entitlements.ai_live_sessions.limit, null);
  assert.equal((await call(`/v1/me/purchases/${p.body.id}`, { account })).body.status, 'succeeded');
  const dup = await call('/v1/me/purchases', { account, body: { plan_code: 'premium_month', provider: 'test' } });
  assert.equal(dup.status, 409);
  assert.equal(dup.body.error.code, 'ALREADY_SUBSCRIBED');

  // A refund stamped before the purchase arrives late: recorded, but does not roll access back.
  assert.equal((await webhook({ type: 'refunded', occurred_at: iso(-1), original_transaction_id: otid })).body.outcome, 'stale');
  assert.equal((await call('/v1/me/subscription', { account })).body.tier, 'premium');

  await webhook({ type: 'renewal_cancelled', occurred_at: iso(0.001), original_transaction_id: otid });
  s = await call('/v1/me/subscription', { account });
  assert.equal(s.body.subscription.will_renew, false);
  assert.equal(s.body.tier, 'premium', 'cancelled renewal keeps access until the period ends');

  await webhook({ type: 'renewed', occurred_at: iso(0.002), original_transaction_id: otid, plan_code: 'premium_year', period_end: iso(365) });
  s = await call('/v1/me/subscription', { account });
  assert.equal(s.body.subscription.status, 'active');
  assert.equal(s.body.subscription.will_renew, true);

  await webhook({ type: 'refunded', occurred_at: iso(0.003), original_transaction_id: otid });
  s = await call('/v1/me/subscription', { account });
  assert.equal(s.body.tier, 'free');
  assert.equal(s.body.subscription.status, 'revoked');
  assert.equal(s.body.entitlements.scans.limit, 10);

  const outbox = (await db.query(`SELECT payload->>'tier' AS tier FROM commerce.outbox WHERE aggregate_id = $1 AND type = 'EntitlementChanged' ORDER BY occurred_at`, [account])).rows;
  assert.deepEqual(outbox.map(r => r.tier), ['premium', 'free']);
  const events = (await db.query('SELECT outcome FROM commerce.provider_event WHERE account_id = $1', [account])).rows.map(r => r.outcome).sort();
  assert.deepEqual(events, ['applied', 'applied', 'applied', 'applied', 'stale']);

  const orphan = await webhook({ type: 'renewed', occurred_at: iso(0), original_transaction_id: 'unknown-' + randomUUID(), plan_code: 'premium_month', period_end: iso(30) });
  assert.equal(orphan.body.outcome, 'unmatched');
  assert.equal((await webhook({ type: 'renewed', occurred_at: iso(0), original_transaction_id: otid, plan_code: 'premium_month' })).status, 400);
});

test('test store: the app confirms or fails a test purchase (demo)', async () => {
  const account = randomUUID();
  const failed = await call('/v1/me/purchases', { account, body: { plan_code: 'premium_month', provider: 'test' } });
  const f = await call(`/v1/me/purchases/${failed.body.id}/test-confirm`, { account, body: { result: 'failed' }, key: null });
  assert.equal(f.body.status, 'failed');
  assert.equal((await call('/v1/me/subscription', { account })).body.tier, 'free');
  const good = await call('/v1/me/purchases', { account, body: { plan_code: 'premium_month', provider: 'test' } });
  const g = await call(`/v1/me/purchases/${good.body.id}/test-confirm`, { account, body: { result: 'succeeded' }, key: null });
  assert.equal(g.body.status, 'succeeded');
  const s = (await call('/v1/me/subscription/restore', { account, method: 'POST' })).body;
  assert.equal(s.tier, 'premium');
  assert.equal(s.subscription.status, 'active');
});

test('bonus: welcome once, concurrent redemptions cannot overdraw, replay', async () => {
  const account = randomUUID();
  const first = await call('/v1/me/bonus', { account });
  assert.equal(first.body.balance, 500);
  assert.match(first.body.referral_code, /^[A-HJ-NP-Z2-9]{8}$/);
  assert.equal((await call('/v1/me/bonus', { account })).body.balance, 500, 'welcome is granted once');

  const [a, b] = await Promise.all([
    call('/v1/me/bonus/redemptions', { account, body: { amount: 300, purpose: 'premium_discount' } }),
    call('/v1/me/bonus/redemptions', { account, body: { amount: 300, purpose: 'ai_credits' } }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [201, 409]);
  const loser = a.status === 409 ? a : b;
  assert.equal(loser.body.error.code, 'INSUFFICIENT_BALANCE');
  assert.equal(loser.body.error.retryable, false);
  assert.equal((await call('/v1/me/bonus', { account })).body.balance, 200);

  const key = randomUUID();
  const r1 = await call('/v1/me/bonus/redemptions', { account, body: { amount: 50, purpose: 'ai_credits' }, key });
  const r2 = await call('/v1/me/bonus/redemptions', { account, body: { amount: 50, purpose: 'ai_credits' }, key });
  assert.equal(r1.status, 201);
  assert.deepEqual(r2.body, r1.body);
  assert.equal(r1.body.balance, 150);
  // A stored failure answers the same on repeat, even if the balance changes in between.
  const k2 = randomUUID();
  assert.equal((await call('/v1/me/bonus/redemptions', { account, body: { amount: 1000, purpose: 'ai_credits' }, key: k2 })).status, 409);
  assert.equal((await call('/v1/me/bonus/redemptions', { account, body: { amount: 1000, purpose: 'ai_credits' }, key: k2, lang: 'uz' })).body.error.message, 'Bonus balans yetarli emas.');

  const list = await call('/v1/me/bonus/entries?limit=2', { account, lang: 'ru' });
  assert.equal(list.body.items.length, 2);
  assert.ok(list.body.next_cursor);
  const rest = await call(`/v1/me/bonus/entries?limit=10&cursor=${list.body.next_cursor}`, { account, lang: 'ru' });
  const all = [...list.body.items, ...rest.body.items];
  assert.equal(all.reduce((s: number, e: any) => s + e.amount, 0), 150);
  assert.equal(all.at(-1).title, 'Приветственный бонус');
});

test('referral: once, no self or loops; first dish rewards both, once', async () => {
  const alice = randomUUID(), bob = randomUUID();
  const code = (await call('/v1/me/bonus', { account: alice })).body.referral_code;
  const bobCode = (await call('/v1/me/bonus', { account: bob })).body.referral_code;
  assert.equal((await call('/v1/me/bonus/referral', { account: alice, body: { code } })).body.error.code, 'REFERRAL_INVALID');
  assert.equal((await call('/v1/me/bonus/referral', { account: bob, body: { code: 'ZZZZZZZZ' } })).body.error.code, 'REFERRAL_INVALID');
  const linked = await call('/v1/me/bonus/referral', { account: bob, body: { code: code.toLowerCase() } });
  assert.equal(linked.status, 200);
  assert.equal(linked.body.referral_applied, true);
  assert.equal((await call('/v1/me/bonus/referral', { account: bob, body: { code } })).body.error.code, 'REFERRAL_ALREADY_SET');
  assert.equal((await call('/v1/me/bonus/referral', { account: alice, body: { code: bobCode } })).body.error.code, 'REFERRAL_INVALID', 'no loops');

  const session = randomUUID();
  assert.equal((await call('/internal/v1/bonus/recipe-completed', { account: bob, body: { account_id: bob, source_id: session }, key: null })).status, 403);
  const done = await call('/internal/v1/bonus/recipe-completed', { body: { account_id: bob, source_id: session }, key: null });
  assert.deepEqual(done.body, { granted: true, referral_rewarded: true, balance: 500 + 50 + 500 });
  const repeat = await call('/internal/v1/bonus/recipe-completed', { body: { account_id: bob, source_id: session }, key: null });
  assert.deepEqual(repeat.body, { granted: false, referral_rewarded: false, balance: 1050 });
  const second = await call('/internal/v1/bonus/recipe-completed', { body: { account_id: bob, source_id: randomUUID() }, key: null });
  assert.deepEqual(second.body, { granted: true, referral_rewarded: false, balance: 1100 });
  assert.equal((await call('/v1/me/bonus', { account: alice })).body.balance, 1000);
});

test('admin: roles, adjustment with reason, reversal once, audit', async () => {
  const account = randomUUID();
  await call('/v1/me/bonus', { account });
  const support: [string, string] = [randomUUID(), 'SUPPORT_MANAGER'];
  const finance: [string, string] = [randomUUID(), 'FINANCE_MANAGER'];
  assert.equal((await call(`/v1/admin/commerce/accounts/${account}`)).status, 401);
  assert.equal((await call(`/v1/admin/commerce/accounts/${account}`, { staff: [randomUUID(), 'CONTENT_MANAGER'] })).status, 403);
  const view = await call(`/v1/admin/commerce/accounts/${account}`, { staff: support });
  assert.equal(view.status, 200);
  assert.equal(view.body.tier, 'free');
  assert.equal(view.body.bonus.balance, 500);
  const welcome = view.body.bonus.entries[0];

  assert.equal((await call(`/v1/admin/commerce/accounts/${account}/bonus-adjustments`, { staff: support, body: { amount: 100, reason: 'goodwill' } })).status, 403);
  assert.equal((await call(`/v1/admin/commerce/accounts/${account}/bonus-adjustments`, { staff: finance, body: { amount: 100, reason: '' } })).status, 400);
  const plus = await call(`/v1/admin/commerce/accounts/${account}/bonus-adjustments`, { staff: finance, body: { amount: 100, reason: 'Support case 42' } });
  assert.equal(plus.status, 201);
  assert.equal(plus.body.balance, 600);
  assert.equal((await call(`/v1/admin/commerce/accounts/${account}/bonus-adjustments`, { staff: finance, body: { amount: -700, reason: 'too much' } })).body.error.code, 'INSUFFICIENT_BALANCE');
  assert.equal((await call(`/v1/admin/commerce/accounts/${randomUUID()}/bonus-adjustments`, { staff: finance, body: { amount: 1, reason: 'nobody' } })).status, 404);

  const rev = await call(`/v1/admin/commerce/accounts/${account}/bonus-entries/${welcome.id}/reversal`, { staff: finance, body: { reason: 'duplicate account' } });
  assert.equal(rev.status, 201);
  assert.equal(rev.body.balance, 100);
  assert.equal(rev.body.entry.reverses_id, welcome.id);
  const twice = await call(`/v1/admin/commerce/accounts/${account}/bonus-entries/${welcome.id}/reversal`, { staff: finance, body: { reason: 'again please' } });
  assert.equal(twice.body.error.code, 'ALREADY_REVERSED');

  const audit = (await db.query('SELECT action FROM commerce.audit_log WHERE object_id = $1 ORDER BY created_at', [account])).rows.map(r => r.action);
  assert.deepEqual(audit, ['bonus.adjust', 'bonus.reverse']);
});
