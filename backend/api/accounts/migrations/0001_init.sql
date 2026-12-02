-- Accounts owns the "accounts" schema. Runs as the schema owner from the migration job;
-- the service role only gets DML (template SR-ENV-02).
CREATE SCHEMA IF NOT EXISTS accounts;

CREATE TABLE accounts.account (
  id uuid PRIMARY KEY,
  phone text UNIQUE NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE accounts.otp_challenge (
  id uuid PRIMARY KEY,
  phone text NOT NULL,
  purpose text NOT NULL,
  source_hash text NOT NULL,
  proof text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0,
  closed boolean NOT NULL DEFAULT false
);
CREATE INDEX otp_challenge_phone_time ON accounts.otp_challenge (phone, issued_at);
CREATE INDEX otp_challenge_source_time ON accounts.otp_challenge (source_hash, issued_at);

-- Replay cache for Idempotency-Key (24 h). The key is stored only as an HMAC;
-- secret parts of a response (tokens) are sealed with a key derived from it.
CREATE TABLE accounts.idempotency_record (
  route text NOT NULL,
  key_hash text NOT NULL,
  fingerprint text NOT NULL,
  status integer NOT NULL,
  body jsonb NOT NULL,
  sealed bytea,
  expires_at timestamptz NOT NULL,
  PRIMARY KEY (route, key_hash)
);
CREATE INDEX idempotency_record_expiry ON accounts.idempotency_record (expires_at);
