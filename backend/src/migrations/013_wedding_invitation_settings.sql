ALTER TABLE weddings
  ADD COLUMN IF NOT EXISTS invitation_settings JSONB NOT NULL DEFAULT '{}'::jsonb
    CHECK (jsonb_typeof(invitation_settings) = 'object');
