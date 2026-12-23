ALTER TABLE guests
  ADD COLUMN IF NOT EXISTS plus_ones integer NOT NULL DEFAULT 0 CHECK (plus_ones >= 0),
  ADD COLUMN IF NOT EXISTS children integer NOT NULL DEFAULT 0 CHECK (children >= 0),
  ADD COLUMN IF NOT EXISTS side text NOT NULL DEFAULT 'Shared'
    CHECK (side IN ('Bride', 'Groom', 'Shared')),
  ADD COLUMN IF NOT EXISTS relationship text NOT NULL DEFAULT '';

ALTER TABLE guests
  ADD CONSTRAINT guests_party_composition_check
  CHECK (plus_ones + children <= party_size);
