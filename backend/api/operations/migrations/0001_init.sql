-- Operations: waitlist and consent, support tickets, published app content (CMS), notifications, audit.

-- Consent history (FR-CON-01): one row per grant; withdrawal closes it. Purpose and channel are separate.
CREATE TABLE operations.consent (
  id            uuid PRIMARY KEY,
  account_id    uuid NOT NULL,
  purpose       text NOT NULL CHECK (purpose IN ('device_launch', 'marketing')),
  channel       text NOT NULL CHECK (channel IN ('push', 'sms', 'telegram')),
  text_version  text NOT NULL,
  granted_at    timestamptz NOT NULL DEFAULT now(),
  withdrawn_at  timestamptz
);
CREATE UNIQUE INDEX consent_active ON operations.consent (account_id, purpose, channel) WHERE withdrawn_at IS NULL;
CREATE INDEX consent_account ON operations.consent (account_id, granted_at DESC);

-- Air fryer interest: one entry per account; a repeat submission updates it (no duplicate in reports).
CREATE TABLE operations.waitlist_entry (
  account_id    uuid PRIMARY KEY,
  product       text NOT NULL DEFAULT 'air_fryer',
  name          text NOT NULL,
  phone         text NOT NULL CHECK (phone ~ '^\+998[0-9]{9}$'),
  city          text NOT NULL,
  channels      text[] NOT NULL,
  lang          text NOT NULL DEFAULT 'uz',
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'withdrawn')),
  submissions   integer NOT NULL DEFAULT 1,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX waitlist_city ON operations.waitlist_entry (city) WHERE status = 'active';

-- Support tickets with type, priority, assignee, status and history (FR-ADM-02).
CREATE TABLE operations.ticket (
  id           uuid PRIMARY KEY,
  number       bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  account_id   uuid NOT NULL,
  type         text NOT NULL CHECK (type IN ('recipe', 'payment', 'app', 'account', 'device', 'other')),
  subject      text NOT NULL,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'in_progress', 'waiting_customer', 'resolved', 'closed')),
  priority     text NOT NULL DEFAULT 'normal' CHECK (priority IN ('low', 'normal', 'high', 'urgent')),
  assignee_id  uuid,
  version      integer NOT NULL DEFAULT 1,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_account ON operations.ticket (account_id, updated_at DESC);
CREATE INDEX ticket_queue ON operations.ticket (status, priority, updated_at DESC);

CREATE TABLE operations.ticket_message (
  id           uuid PRIMARY KEY,
  ticket_id    uuid NOT NULL REFERENCES operations.ticket (id),
  author_type  text NOT NULL CHECK (author_type IN ('customer', 'staff')),
  author_id    uuid NOT NULL,
  body         text NOT NULL,
  internal     boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (NOT internal OR author_type = 'staff')
);
CREATE INDEX ticket_message_ticket ON operations.ticket_message (ticket_id, created_at);

CREATE TABLE operations.ticket_event (
  id          uuid PRIMARY KEY,
  ticket_id   uuid NOT NULL REFERENCES operations.ticket (id),
  actor_id    uuid NOT NULL,
  field       text NOT NULL,
  old_value   text,
  new_value   text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ticket_event_ticket ON operations.ticket_event (ticket_id, created_at);

-- Published app content (FR-ADM-04): draft -> published -> retired, by version. Clients read only published.
CREATE TABLE operations.cms_document (
  key           text NOT NULL CHECK (key IN ('home', 'device_card', 'app_config')),
  version       integer NOT NULL CHECK (version > 0),
  status        text NOT NULL CHECK (status IN ('draft', 'published', 'retired')),
  body          jsonb NOT NULL,
  created_by    uuid,
  published_by  uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  published_at  timestamptz,
  PRIMARY KEY (key, version)
);
CREATE UNIQUE INDEX cms_one_published ON operations.cms_document (key) WHERE status = 'published';
CREATE UNIQUE INDEX cms_one_draft ON operations.cms_document (key) WHERE status = 'draft';

-- Notifications (FR-ADM-06): a campaign queues deliveries; consent is checked again at delivery.
CREATE TABLE operations.notification (
  id          uuid PRIMARY KEY,
  audience    text NOT NULL CHECK (audience IN ('waitlist')),
  purpose     text NOT NULL CHECK (purpose IN ('device_launch', 'marketing')),
  channel     text NOT NULL CHECK (channel IN ('push', 'sms', 'telegram')),
  title       jsonb NOT NULL,
  body        jsonb NOT NULL,
  created_by  uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE operations.delivery (
  id               uuid PRIMARY KEY,
  notification_id  uuid NOT NULL REFERENCES operations.notification (id),
  account_id       uuid NOT NULL,
  status           text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'sent', 'skipped_no_consent', 'failed')),
  attempts         integer NOT NULL DEFAULT 0,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (notification_id, account_id)
);
CREATE INDEX delivery_queued ON operations.delivery (updated_at) WHERE status = 'queued';

CREATE TABLE operations.audit_log (
  id           uuid PRIMARY KEY,
  actor_id     uuid NOT NULL,
  action       text NOT NULL,
  object_type  text NOT NULL,
  object_id    text NOT NULL,
  details      jsonb NOT NULL DEFAULT '{}',
  request_id   text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_object ON operations.audit_log (object_type, object_id, created_at);

-- Idempotency-Key replay store, scoped to the caller and route (24 h).
CREATE TABLE operations.idempotency_record (
  actor_id     uuid NOT NULL,
  route        text NOT NULL,
  key          text NOT NULL,
  fingerprint  text NOT NULL,
  status       integer NOT NULL,
  body         jsonb,
  expires_at   timestamptz NOT NULL,
  PRIMARY KEY (actor_id, route, key)
);
