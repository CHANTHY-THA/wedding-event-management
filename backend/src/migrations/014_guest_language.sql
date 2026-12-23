-- The language a guest's invitation opens in. '' follows the app's default language.
ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT ''
    CHECK (language IN ('', 'en', 'km'));
