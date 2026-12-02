import { randomInt } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { Fail } from './http.ts';
import { BONUS, label, type Lang } from './i18n.ts';
import { uuidv7 } from './ids.ts';

/**
 * Bonus ledger (FR-BON-01). The balance on bonus_account is the sum of entries and only changes in
 * the same transaction as the entry. Spending uses a conditional UPDATE (balance >= amount), so two
 * concurrent redemptions cannot overdraw. Each grant has a dedupe key, so a repeated trigger is a no-op.
 */
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => Array.from({ length: 8 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
export const REFERRAL_CODE = /^[A-HJ-NP-Z2-9]{8}$/;

type Entry = { id: string; kind: string; amount: string | number; rule_code: string | null; purpose: string | null; reason: string | null; created_at: Date; reverses_id: string | null };

export function entryView(e: Entry, lang: Lang) {
  const key = e.rule_code ?? e.purpose ?? e.kind;
  return {
    id: e.id, kind: e.kind, amount: Number(e.amount), title: label(BONUS, key, lang), code: key,
    reverses_id: e.reverses_id, created_at: e.created_at,
  };
}

async function account(db: PoolClient, accountId: string, lock = false) {
  return (await db.query(`SELECT * FROM commerce.bonus_account WHERE account_id = $1${lock ? ' FOR UPDATE' : ''}`, [accountId])).rows[0];
}

/** Opens the bonus account on first use and grants the welcome bonus once. */
export async function ensureAccount(db: PoolClient, accountId: string): Promise<void> {
  for (let i = 0; i < 5; i++) {
    if (await account(db, accountId)) return;
    const created = await db.query(
      'INSERT INTO commerce.bonus_account (account_id, referral_code) VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING account_id',
      [accountId, newCode()]);
    if (created.rowCount) { await accrue(db, accountId, 'welcome', 'welcome'); return; }
  }
  throw new Error('could not allocate a referral code');
}

/** Grants the active version of a rule once per dedupe key. Returns the entry, or null if already granted. */
export async function accrue(db: PoolClient, accountId: string, rule: string, dedupeKey: string): Promise<Entry | null> {
  const r = (await db.query('SELECT version, amount FROM commerce.bonus_rule WHERE code = $1 AND active', [rule])).rows[0];
  if (!r) return null;
  const entry = (await db.query(
    `INSERT INTO commerce.bonus_entry (id, account_id, kind, amount, rule_code, rule_version, dedupe_key)
     VALUES ($1, $2, 'accrual', $3, $4, $5, $6) ON CONFLICT (account_id, dedupe_key) DO NOTHING RETURNING *`,
    [uuidv7(), accountId, r.amount, rule, r.version, dedupeKey])).rows[0];
  if (!entry) return null;
  await db.query('UPDATE commerce.bonus_account SET balance = balance + $2, updated_at = now() WHERE account_id = $1', [accountId, r.amount]);
  return entry;
}

/** Takes points off if the balance allows it; otherwise 409 INSUFFICIENT_BALANCE. */
async function debit(db: PoolClient, accountId: string, amount: number): Promise<number> {
  const row = (await db.query(
    'UPDATE commerce.bonus_account SET balance = balance - $2, updated_at = now() WHERE account_id = $1 AND balance >= $2 RETURNING balance',
    [accountId, amount])).rows[0];
  if (!row) throw new Fail('INSUFFICIENT_BALANCE');
  return Number(row.balance);
}

export async function summary(db: PoolClient, accountId: string) {
  await ensureAccount(db, accountId);
  const a = await account(db, accountId);
  const rules = (await db.query('SELECT code, amount FROM commerce.bonus_rule WHERE active ORDER BY code')).rows;
  return {
    balance: Number(a.balance), referral_code: a.referral_code, referral_applied: a.referred_by !== null,
    rules: Object.fromEntries(rules.map(r => [r.code, r.amount])),
  };
}

export async function entries(pool: Pool, accountId: string, lang: Lang, limit: number, offset: number) {
  const rows = (await pool.query(
    'SELECT * FROM commerce.bonus_entry WHERE account_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2 OFFSET $3',
    [accountId, limit + 1, offset])).rows;
  return { items: rows.slice(0, limit).map(e => entryView(e, lang)), more: rows.length > limit };
}

export const PURPOSES = ['premium_discount', 'ai_credits'] as const;

export async function redeem(db: PoolClient, accountId: string, amount: number, purpose: string, lang: Lang) {
  await ensureAccount(db, accountId);
  const balance = await debit(db, accountId, amount);
  const entry = (await db.query(
    `INSERT INTO commerce.bonus_entry (id, account_id, kind, amount, purpose, dedupe_key)
     VALUES ($1, $2, 'redemption', $3, $4, $5) RETURNING *`,
    [uuidv7(), accountId, -amount, purpose, 'redemption:' + uuidv7()])).rows[0];
  await db.query(`INSERT INTO commerce.outbox (id, type, aggregate_id, version, payload) VALUES ($1, 'BonusRedeemed', $2, 1, $3)`,
    [uuidv7(), accountId, JSON.stringify({ account_id: accountId, entry_id: entry.id, amount, purpose })]);
  return { entry: entryView(entry, lang), balance };
}

/** Links the caller to a referrer once. Self-referral and two-way loops are rejected. */
export async function applyReferral(db: PoolClient, accountId: string, code: string) {
  await ensureAccount(db, accountId);
  const me = await account(db, accountId, true);
  if (me.referred_by) throw new Fail('REFERRAL_ALREADY_SET');
  const referrer = (await db.query('SELECT account_id, referred_by FROM commerce.bonus_account WHERE referral_code = $1', [code])).rows[0];
  if (!referrer || referrer.account_id === accountId || referrer.referred_by === accountId) throw new Fail('REFERRAL_INVALID');
  await db.query('UPDATE commerce.bonus_account SET referred_by = $2, updated_at = now() WHERE account_id = $1', [accountId, referrer.account_id]);
}

/**
 * A finished dish (called by Kitchen once cooking sessions exist): +recipe_completed once per session,
 * and on the first one, the referral reward for both people, once.
 */
export async function recipeCompleted(db: PoolClient, accountId: string, sourceId: string) {
  await ensureAccount(db, accountId);
  const granted = await accrue(db, accountId, 'recipe_completed', 'recipe_completed:' + sourceId);
  const me = await account(db, accountId, true);
  let referral = false;
  if (granted && me.referred_by && !me.referral_rewarded) {
    await db.query('UPDATE commerce.bonus_account SET referral_rewarded = true WHERE account_id = $1', [accountId]);
    await accrue(db, accountId, 'referral', 'referral:referee');
    await accrue(db, me.referred_by, 'referral', 'referral:' + accountId);
    referral = true;
  }
  return { granted: !!granted, referral_rewarded: referral, balance: Number((await account(db, accountId)).balance) };
}

export async function adjust(db: PoolClient, accountId: string, amount: number, reason: string, actorId: string, lang: Lang) {
  if (!(await account(db, accountId, true))) throw new Fail('NOT_FOUND');
  if (amount < 0) await debit(db, accountId, -amount);
  else await db.query('UPDATE commerce.bonus_account SET balance = balance + $2, updated_at = now() WHERE account_id = $1', [accountId, amount]);
  const entry = (await db.query(
    `INSERT INTO commerce.bonus_entry (id, account_id, kind, amount, reason, actor_id, dedupe_key)
     VALUES ($1, $2, 'adjustment', $3, $4, $5, $6) RETURNING *`,
    [uuidv7(), accountId, amount, reason, actorId, 'adjustment:' + uuidv7()])).rows[0];
  return { entry: entryView(entry, lang), balance: Number((await account(db, accountId)).balance) };
}

/** Compensating entry for an accrual or a positive adjustment; one reversal per entry. */
export async function reverse(db: PoolClient, accountId: string, entryId: string, reason: string, actorId: string, lang: Lang) {
  const original = (await db.query('SELECT * FROM commerce.bonus_entry WHERE id = $1 AND account_id = $2 FOR UPDATE', [entryId, accountId])).rows[0];
  if (!original) throw new Fail('NOT_FOUND');
  if (Number(original.amount) <= 0 || !['accrual', 'adjustment'].includes(original.kind)) throw new Fail('VALIDATION_ERROR', { field: 'entry_id' });
  const done = await db.query('SELECT 1 FROM commerce.bonus_entry WHERE reverses_id = $1', [entryId]);
  if (done.rowCount) throw new Fail('ALREADY_REVERSED');
  await account(db, accountId, true);
  const balance = await debit(db, accountId, Number(original.amount));
  const entry = (await db.query(
    `INSERT INTO commerce.bonus_entry (id, account_id, kind, amount, reverses_id, reason, actor_id, dedupe_key)
     VALUES ($1, $2, 'reversal', $3, $4, $5, $6, $7) RETURNING *`,
    [uuidv7(), accountId, -Number(original.amount), entryId, reason, actorId, 'reversal:' + entryId])).rows[0];
  return { entry: entryView(entry, lang), balance };
}
