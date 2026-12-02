-- Cooking sessions (FR-COOK-01..05): the confirmed state of one person cooking one recipe.
-- The recipe steps are copied into the session, so a recipe edited mid-cooking does not shift the steps.

CREATE TABLE kitchen.cooking_session (
  id               uuid PRIMARY KEY,
  account_id       uuid NOT NULL,
  recipe_id        uuid NOT NULL REFERENCES kitchen.recipe,
  recipe_updated_at timestamptz NOT NULL,          -- which edit of the recipe the steps came from
  steps            jsonb NOT NULL,                 -- [{position, title{uz,ru,en}, body{..}, timer_seconds}]
  start_mode       text NOT NULL CHECK (start_mode IN ('beginning', 'middle')),
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'paused', 'completed', 'abandoned')),
  current_step     integer NOT NULL CHECK (current_step > 0),
  completed_steps  integer[] NOT NULL DEFAULT '{}',
  products         text[] NOT NULL DEFAULT '{}',   -- product slugs the person has (from a scan or by hand)
  version          integer NOT NULL DEFAULT 1,     -- every applied action adds one; clients send it back
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz
);
CREATE INDEX cooking_session_account ON kitchen.cooking_session (account_id, updated_at DESC);

-- A timer keeps its end time, so it can be shown and marked expired after a restart.
CREATE TABLE kitchen.session_timer (
  id           uuid PRIMARY KEY,
  session_id   uuid NOT NULL REFERENCES kitchen.cooking_session ON DELETE CASCADE,
  step         integer NOT NULL,
  label        text,
  seconds      integer NOT NULL CHECK (seconds BETWEEN 1 AND 86400),
  ends_at      timestamptz NOT NULL,
  cancelled_at timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX session_timer_session ON kitchen.session_timer (session_id);

-- Every applied action, keyed by the client's action id: a repeat (two devices, a retry, a late
-- assistant answer) is answered from here and never applied twice.
CREATE TABLE kitchen.session_action (
  session_id   uuid NOT NULL REFERENCES kitchen.cooking_session ON DELETE CASCADE,
  action_id    uuid NOT NULL,
  type         text NOT NULL,
  source       text NOT NULL CHECK (source IN ('user', 'assistant')),
  payload      jsonb NOT NULL DEFAULT '{}',
  from_version integer NOT NULL,
  to_version   integer NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (session_id, action_id)
);

-- Events written in the same transaction as the state they describe (CookingSessionCompleted for
-- bonuses and analytics). Publishing to the broker comes later.
CREATE TABLE kitchen.outbox (
  id            uuid PRIMARY KEY,
  type          text NOT NULL,
  aggregate_id  uuid NOT NULL,
  payload       jsonb NOT NULL,
  occurred_at   timestamptz NOT NULL DEFAULT now(),
  published_at  timestamptz
);
CREATE INDEX outbox_unpublished ON kitchen.outbox (occurred_at) WHERE published_at IS NULL;
