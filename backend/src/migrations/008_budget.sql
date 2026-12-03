CREATE TABLE wedding_budgets (
  wedding_id INTEGER PRIMARY KEY REFERENCES weddings (id) ON DELETE CASCADE,
  total NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (total >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE budget_expenses (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wedding_id INTEGER NOT NULL REFERENCES weddings (id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  vendor_id INTEGER CHECK (vendor_id IS NULL OR vendor_id > 0),
  vendor_name TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL,
  estimated NUMERIC(14, 2) NOT NULL CHECK (estimated > 0),
  paid NUMERIC(14, 2) NOT NULL DEFAULT 0 CHECK (paid >= 0),
  due_date DATE,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX budget_expenses_wedding_idx
  ON budget_expenses (wedding_id, category, name, id);
