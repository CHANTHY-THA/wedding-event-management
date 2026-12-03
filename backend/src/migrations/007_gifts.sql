CREATE TABLE gifts (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wedding_id INTEGER NOT NULL REFERENCES weddings (id) ON DELETE CASCADE,
  guest_id INTEGER REFERENCES guests (id) ON DELETE SET NULL,
  giver_name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('Cash', 'Gift')),
  amount NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  currency TEXT NOT NULL CHECK (currency IN ('USD', 'KHR')),
  item TEXT NOT NULL DEFAULT '',
  received_at DATE NOT NULL,
  recorded_by TEXT NOT NULL DEFAULT '',
  thanked BOOLEAN NOT NULL DEFAULT FALSE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (type = 'Cash' OR amount = 0)
);

CREATE INDEX gifts_wedding_received_idx ON gifts (wedding_id, received_at DESC, id DESC);
