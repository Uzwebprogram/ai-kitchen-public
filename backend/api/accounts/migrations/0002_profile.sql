-- Customer profile (name, taste preferences, allergies) and account status for Core Admin (FR-ADM-02).
ALTER TABLE accounts.account
  ADD COLUMN display_name text CHECK (display_name IS NULL OR char_length(display_name) BETWEEN 1 AND 60),
  ADD COLUMN experience text NOT NULL DEFAULT 'mid' CHECK (experience IN ('new', 'mid', 'pro')),
  ADD COLUMN goals text[] NOT NULL DEFAULT '{}',
  ADD COLUMN diet text[] NOT NULL DEFAULT '{}',
  ADD COLUMN allergies text[] NOT NULL DEFAULT '{}',
  ADD COLUMN profile_version integer NOT NULL DEFAULT 0,
  ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'blocked')),
  ADD COLUMN status_reason text,
  ADD COLUMN status_changed_at timestamptz,
  ADD COLUMN last_login_at timestamptz,
  ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX account_created ON accounts.account (created_at DESC, id DESC);
CREATE INDEX account_status ON accounts.account (status);

-- Staff actions on customer accounts: who, what, why (FR-ADM-08).
CREATE TABLE accounts.audit_log (
  id          uuid PRIMARY KEY,
  actor_id    uuid NOT NULL,
  action      text NOT NULL,
  account_id  uuid NOT NULL,
  details     jsonb NOT NULL DEFAULT '{}',
  request_id  text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_account ON accounts.audit_log (account_id, created_at DESC);
