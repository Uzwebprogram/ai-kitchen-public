-- AI Core: versioned model configurations, evaluation runs, budget reservations, usage and cost, audit.

-- One configuration per feature and version (FR-AI-01, FR-AI-04): provider, model, fallback, prompt and
-- tariff are fixed per version, so every call can say exactly what produced it.
CREATE TABLE ai.model_config (
  feature         text NOT NULL CHECK (feature IN ('scan.products', 'cooking.step')),
  version         integer NOT NULL CHECK (version > 0),
  status          text NOT NULL CHECK (status IN ('draft', 'published', 'retired')),
  provider        text NOT NULL,
  model           text NOT NULL,
  fallback        jsonb,               -- {"provider": "...", "model": "..."} or null
  prompt          jsonb NOT NULL,      -- {"version": "v1", "system": {"uz": "...", "ru": "...", "en": "..."}}
  params          jsonb NOT NULL DEFAULT '{}',
  pricing         jsonb NOT NULL,      -- {"version": "p1", "input_per_1k": .., "output_per_1k": .., "per_image": .., "per_audio_minute": ..} USD
  created_by      uuid,
  published_by    uuid,
  created_at      timestamptz NOT NULL DEFAULT now(),
  published_at    timestamptz,
  PRIMARY KEY (feature, version)
);
CREATE UNIQUE INDEX model_config_one_published ON ai.model_config (feature) WHERE status = 'published';

-- A reference run of a configuration over the published evaluation set, per language.
CREATE TABLE ai.evaluation_run (
  id           uuid PRIMARY KEY,
  feature      text NOT NULL,
  version      integer NOT NULL,
  passed       boolean NOT NULL,
  results      jsonb NOT NULL,      -- {"uz": {"cases": n, "passed": n, "rate": x}, ...}
  failures     jsonb NOT NULL DEFAULT '[]',
  threshold    numeric NOT NULL,
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (feature, version) REFERENCES ai.model_config (feature, version)
);
CREATE INDEX evaluation_run_config ON ai.evaluation_run (feature, version, created_at DESC);

-- Quota held before a provider call and settled after it. A stale reservation is released by the sweeper.
CREATE TABLE ai.budget_reservation (
  call_id      uuid PRIMARY KEY,
  account_id   uuid NOT NULL,
  feature      text NOT NULL,
  period       text NOT NULL,       -- YYYY-MM in Asia/Tashkent
  status       text NOT NULL DEFAULT 'reserved' CHECK (status IN ('reserved', 'settled', 'released')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  settled_at   timestamptz
);
CREATE INDEX budget_open ON ai.budget_reservation (account_id, feature, period) WHERE status <> 'released';
CREATE INDEX budget_stale ON ai.budget_reservation (created_at) WHERE status = 'reserved';

-- One accounted cost per call (FR-AI-03): call_id is unique, so a retried report does not add cost.
CREATE TABLE ai.usage_event (
  call_id          uuid PRIMARY KEY,
  account_id       uuid,
  session_id       uuid,
  feature          text NOT NULL,
  config_version   integer NOT NULL,
  prompt_version   text NOT NULL,
  provider         text NOT NULL,
  model            text NOT NULL,
  fallback_used    boolean NOT NULL DEFAULT false,
  outcome          text NOT NULL CHECK (outcome IN ('ok', 'clarify', 'degraded')),
  input_tokens     integer NOT NULL DEFAULT 0,
  output_tokens    integer NOT NULL DEFAULT 0,
  images           integer NOT NULL DEFAULT 0,
  audio_seconds    numeric NOT NULL DEFAULT 0,
  cost_usd_micros  bigint NOT NULL DEFAULT 0,
  pricing_version  text NOT NULL,
  latency_ms       integer NOT NULL DEFAULT 0,
  lang             text NOT NULL,
  response         jsonb NOT NULL,      -- returned again for a repeated call_id
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_time ON ai.usage_event (created_at);
CREATE INDEX usage_account ON ai.usage_event (account_id, created_at);

CREATE TABLE ai.audit_log (
  id           uuid PRIMARY KEY,
  actor_id     uuid NOT NULL,
  action       text NOT NULL,
  object_id    text NOT NULL,
  details      jsonb NOT NULL DEFAULT '{}',
  request_id   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
