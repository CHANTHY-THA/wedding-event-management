CREATE TABLE wedding_events (
  wedding_id INTEGER NOT NULL REFERENCES weddings (id) ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  partner_one TEXT NOT NULL,
  partner_two TEXT NOT NULL,
  event_date DATE NOT NULL,
  rsvp_deadline DATE NOT NULL,
  time TEXT NOT NULL,
  venue TEXT NOT NULL,
  city TEXT NOT NULL,
  venue_address TEXT NOT NULL DEFAULT '',
  map_url TEXT NOT NULL DEFAULT '',
  cover_photo_url TEXT NOT NULL DEFAULT '',
  program_agenda JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(program_agenda) = 'array'),
  archived BOOLEAN NOT NULL DEFAULT FALSE,
  managers TEXT[] NOT NULL DEFAULT '{}',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (wedding_id, id)
);

CREATE INDEX wedding_events_wedding_archived_idx
  ON wedding_events (wedding_id, archived, created_at);
