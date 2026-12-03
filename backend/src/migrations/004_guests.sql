-- The guests table began as just the invitation link (002). The planner's guest list
-- needs the rest of the guest details.
ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS nickname text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS guest_group text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS phone text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS email text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS party_size integer NOT NULL DEFAULT 1
    CHECK (party_size BETWEEN 1 AND 50),
  ADD COLUMN IF NOT EXISTS rsvp text NOT NULL DEFAULT 'Pending'
    CHECK (rsvp IN ('Pending', 'Confirmed', 'Declined')),
  ADD COLUMN IF NOT EXISTS attending_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS checked_in boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS meal_choice text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS wish text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS note text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS table_id integer,
  ADD COLUMN IF NOT EXISTS responded_at timestamptz,
  ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS guests_wedding_idx ON guests (wedding_id);