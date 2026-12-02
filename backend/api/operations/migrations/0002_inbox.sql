-- In-app notification inbox for the mobile app. A notification to everyone or to one account goes
-- only to the inbox (no delivery rows); waitlist campaigns that were delivered also show there.
ALTER TABLE operations.notification DROP CONSTRAINT notification_audience_check;
ALTER TABLE operations.notification DROP CONSTRAINT notification_purpose_check;
ALTER TABLE operations.notification DROP CONSTRAINT notification_channel_check;
ALTER TABLE operations.notification
  ADD COLUMN target_account_id uuid,
  ADD CONSTRAINT notification_audience_check CHECK (audience IN ('waitlist', 'all', 'account')),
  ADD CONSTRAINT notification_purpose_check CHECK (purpose IN ('device_launch', 'marketing', 'service')),
  ADD CONSTRAINT notification_channel_check CHECK (channel IN ('push', 'sms', 'telegram', 'inbox')),
  ADD CONSTRAINT notification_target_check CHECK ((audience = 'account') = (target_account_id IS NOT NULL)),
  -- Inbox messages are service information; consent-bound purposes keep going through the waitlist channels.
  ADD CONSTRAINT notification_inbox_check CHECK ((channel = 'inbox') = (audience IN ('all', 'account')) AND (channel = 'inbox') = (purpose = 'service'));
CREATE INDEX notification_inbox ON operations.notification (created_at DESC) WHERE channel = 'inbox';
CREATE INDEX notification_target ON operations.notification (target_account_id, created_at DESC) WHERE target_account_id IS NOT NULL;
CREATE INDEX delivery_account ON operations.delivery (account_id) WHERE status = 'sent';

CREATE TABLE operations.inbox_read (
  account_id       uuid NOT NULL,
  notification_id  uuid NOT NULL REFERENCES operations.notification (id),
  read_at          timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, notification_id)
);
