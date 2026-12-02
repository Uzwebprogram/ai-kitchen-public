import { api } from './http';

// Shapes from contracts/openapi/commerce.json. Titles and plan names arrive localised.
type Limit = { limit: number | null; period: 'month' };
export type Entitlements = {
  ai_live_sessions: Limit;
  scans: Limit;
  resume_cooking: boolean;
  ad_free: boolean;
};
export type Plan = {
  code: string;
  name: string;
  period: 'month' | 'year';
  price_uzs: number;
  trial_days: number;
  price_version: number;
};
export type Plans = {
  currency: 'UZS';
  items: Plan[];
  entitlements: { free: Entitlements; premium: Entitlements };
};
export type Subscription = {
  tier: 'free' | 'premium';
  subscription: null | {
    plan_code: string;
    plan_name: string;
    status: 'trialing' | 'active' | 'grace' | 'canceled' | 'expired' | (string & {});
    will_renew: boolean;
    current_period_end: string;
    trial_end: string | null;
    provider: string;
  };
  entitlements: Entitlements;
};
export type Purchase = {
  id: string;
  plan_code: string;
  plan_name: string;
  provider: string;
  status: 'pending' | 'succeeded' | 'failed';
  failure_code: string | null;
  price_uzs: number;
  trial_days: number;
  created_at: string;
};
export type Bonus = {
  balance: number;
  referral_code: string;
  referral_applied: boolean;
  rules: Record<string, number>;
};
export type BonusEntry = {
  id: string;
  kind: 'accrual' | 'redemption' | 'expiry' | 'reversal' | 'adjustment';
  amount: number;
  title: string;
  code: string;
  created_at: string;
};

export const commerce = {
  plans: () => api<Plans>('/v1/plans'),
  subscription: () => api<Subscription>('/v1/me/subscription', { auth: 'required' }),
  restore: () =>
    api<Subscription>('/v1/me/subscription/restore', {
      method: 'POST',
      auth: 'required',
    }),
  // provider "test" is the local fake store; real builds pass the Apple/Google provider.
  purchase: (plan_code: string) =>
    api<Purchase>('/v1/me/purchases', {
      method: 'POST',
      body: { plan_code, provider: 'test' },
      auth: 'required',
      idempotent: true,
    }),
  getPurchase: (id: string) => api<Purchase>(`/v1/me/purchases/${id}`, { auth: 'required' }),
  testConfirm: (id: string, result: 'succeeded' | 'failed') =>
    api<Purchase>(`/v1/me/purchases/${id}/test-confirm`, {
      method: 'POST',
      body: { result },
      auth: 'required',
    }),
  bonus: () => api<Bonus>('/v1/me/bonus', { auth: 'required' }),
  entries: (cursor?: string) =>
    api<{ items: BonusEntry[]; next_cursor: string | null }>(`/v1/me/bonus/entries?limit=30${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`, { auth: 'required' }),
  applyReferral: (code: string) =>
    api<Bonus>('/v1/me/bonus/referral', {
      method: 'POST',
      body: { code },
      auth: 'required',
      idempotent: true,
    }),
  redeem: (amount: number, purpose: 'premium_discount' | 'ai_credits') =>
    api<unknown>('/v1/me/bonus/redemptions', {
      method: 'POST',
      body: { amount, purpose },
      auth: 'required',
      idempotent: true,
    }),
};

export const fmtUzs = (n: number) => n.toLocaleString('ru-RU').replace(/ /g, ' ');
