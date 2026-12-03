ALTER TABLE wedding_events
  ADD COLUMN IF NOT EXISTS program_agenda JSONB NOT NULL DEFAULT '[]'::jsonb
    CHECK (jsonb_typeof(program_agenda) = 'array');
