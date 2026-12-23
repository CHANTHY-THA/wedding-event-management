-- What happened on a wedding that its managers (couple and planner) should hear about:
--   'rsvp':          a guest answered their invitation, or changed an earlier answer.
--   'gift':          a family helper recorded a cash envelope or a gift.
--   'template-paid': a template purchase was paid; the design can be used.
-- `data` holds what the message shows (names, counts, amounts). Text from guests stays data:
-- the app escapes it like any other text.
CREATE TABLE notifications (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wedding_id INTEGER NOT NULL REFERENCES weddings (id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('rsvp', 'gift', 'template-paid')),
  data JSONB NOT NULL DEFAULT '{}'::jsonb,
  -- Who caused it, if a signed-in user did; they are not notified of their own action.
  actor_user_id INTEGER REFERENCES users (id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX notifications_wedding_idx ON notifications (wedding_id, id DESC);

-- One row per notification a user has read; everything else counts as unread.
CREATE TABLE notification_reads (
  notification_id INTEGER NOT NULL REFERENCES notifications (id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  PRIMARY KEY (notification_id, user_id)
);
