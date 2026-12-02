-- Commerce: plans and prices, subscriptions, purchases, provider events, bonus ledger, outbox.
-- Money is integer UZS (no minor unit in practice). Timestamps are UTC.

-- Versioned prices (FR-ADM-05). One active version per plan; old versions stay for history.
CREATE TABLE commerce.plan_price (
  id          uuid PRIMARY KEY,
  plan_code   text NOT NULL CHECK (plan_code IN ('premium_month', 'premium_year')),
  version     integer NOT NULL CHECK (version > 0),
  period      text NOT NULL CHECK (period IN ('month', 'year')),
  price_uzs   bigint NOT NULL CHECK (price_uzs > 0),
  trial_days  integer NOT NULL DEFAULT 0 CHECK (trial_days BETWEEN 0 AND 90),
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (plan_code, version)
);
CREATE UNIQUE INDEX plan_price_one_active ON commerce.plan_price (plan_code) WHERE active;

-- Sample prices from the prototype; D03 must confirm them before launch.
INSERT INTO commerce.plan_price (id, plan_code, version, period, price_uzs, trial_days) VALUES
  ('0193a000-0000-7000-8000-000000000001', 'premium_month', 1, 'month', 49000, 0),
  ('0193a000-0000-7000-8000-000000000002', 'premium_year', 1, 'year', 399000, 7);

-- One subscription per account. Access = status in (trialing, active) and current_period_end > now().
-- last_event_at guards against out-of-order provider events (FR-PAY-02).
CREATE TABLE commerce.subscription (
  account_id               uuid PRIMARY KEY,
  plan_code                text NOT NULL,
  price_id                 uuid REFERENCES commerce.plan_price (id),
  status                   text NOT NULL CHECK (status IN ('trialing', 'active', 'expired', 'revoked')),
  will_renew               boolean NOT NULL DEFAULT true,
  provider                 text NOT NULL,
  original_transaction_id  text NOT NULL,
  current_period_end       timestamptz NOT NULL,
  trial_end                timestamptz,
  last_event_at            timestamptz NOT NULL,
  version                  integer NOT NULL DEFAULT 1,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, original_transaction_id)
);

-- A purchase started in the app. Its id travels to the store as the account token
-- (Apple appAccountToken / Google obfuscatedAccountId), so store events find the account.
CREATE TABLE commerce.purchase (
  id                       uuid PRIMARY KEY,
  account_id               uuid NOT NULL,
  plan_code                text NOT NULL,
  price_id                 uuid NOT NULL REFERENCES commerce.plan_price (id),
  provider                 text NOT NULL,
  status                   text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'succeeded', 'failed')),
  failure_code             text,
  original_transaction_id  text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX purchase_account ON commerce.purchase (account_id, created_at DESC);

-- Every provider event once, identified by source and external id. outcome records what it did.
CREATE TABLE commerce.provider_event (
  provider      text NOT NULL,
  external_id   text NOT NULL,
  type          text NOT NULL,
  account_id    uuid,
  occurred_at   timestamptz NOT NULL,
  received_at   timestamptz NOT NULL DEFAULT now(),
  outcome       text NOT NULL CHECK (outcome IN ('applied', 'stale', 'unmatched', 'ignored')),
  payload       jsonb NOT NULL,
  PRIMARY KEY (provider, external_id)
);
CREATE INDEX provider_event_account ON commerce.provider_event (account_id, occurred_at DESC);
CREATE INDEX provider_event_unmatched ON commerce.provider_event (received_at) WHERE outcome = 'unmatched';

-- Bonus rules are versioned; an entry records the version it was granted under (FR-BON-01).
CREATE TABLE commerce.bonus_rule (
  code        text NOT NULL,
  version     integer NOT NULL,
  amount      integer NOT NULL CHECK (amount > 0),
  active      boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (code, version)
);
CREATE UNIQUE INDEX bonus_rule_one_active ON commerce.bonus_rule (code) WHERE active;
INSERT INTO commerce.bonus_rule (code, version, amount) VALUES
  ('welcome', 1, 500), ('referral', 1, 500), ('recipe_completed', 1, 50);

CREATE TABLE commerce.bonus_account (
  account_id         uuid PRIMARY KEY,
  balance            bigint NOT NULL DEFAULT 0 CHECK (balance >= 0),
  referral_code      text NOT NULL UNIQUE,
  referred_by        uuid REFERENCES commerce.bonus_account (account_id),
  referral_rewarded  boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (referred_by IS NULL OR referred_by <> account_id)
);

-- Append-only ledger. Accrual, redemption, expiry, reversal and manual adjustment are separate entries.
-- dedupe_key makes every grant or spend happen once per account.
CREATE TABLE commerce.bonus_entry (
  id            uuid PRIMARY KEY,
  account_id    uuid NOT NULL REFERENCES commerce.bonus_account (account_id),
  kind          text NOT NULL CHECK (kind IN ('accrual', 'redemption', 'expiry', 'reversal', 'adjustment')),
  amount        bigint NOT NULL CHECK (amount <> 0),
  rule_code     text,
  rule_version  integer,
  purpose       text,
  dedupe_key    text NOT NULL,
  reverses_id   uuid UNIQUE REFERENCES commerce.bonus_entry (id),
  reason        text,
  actor_id      uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  UNIQUE (account_id, dedupe_key)
);
CREATE INDEX bonus_entry_account ON commerce.bonus_entry (account_id, created_at DESC, id DESC);

-- Idempotency-Key replay store, scoped to the caller and route (24 h).
CREATE TABLE commerce.idempotency_record (
  actor_id     uuid NOT NULL,
  route        text NOT NULL,
  key          text NOT NULL,
  fingerprint  text NOT NULL,
  status       integer NOT NULL,
  body         jsonb,
  expires_at   timestamptz NOT NULL,
  PRIMARY KEY (actor_id, route, key)
);

-- Transactional outbox: written with the state change, published when the broker exists.
CREATE TABLE commerce.outbox (
  id            uuid PRIMARY KEY,
  type          text NOT NULL,
  aggregate_id  uuid NOT NULL,
  version       integer NOT NULL,
  payload       jsonb NOT NULL,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  published_at  timestamptz
);
CREATE INDEX outbox_unpublished ON commerce.outbox (occurred_at) WHERE published_at IS NULL;

CREATE TABLE commerce.audit_log (
  id           uuid PRIMARY KEY,
  actor_id     uuid NOT NULL,
  action       text NOT NULL,
  object_type  text NOT NULL,
  object_id    uuid NOT NULL,
  details      jsonb NOT NULL DEFAULT '{}',
  request_id   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
