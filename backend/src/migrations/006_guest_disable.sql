ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS disabled_at timestamptz;
