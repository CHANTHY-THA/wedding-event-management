-- Each user's colour theme for the planner app:
--   'system': follow the device's light or dark setting. The default.
--   'light' / 'dark': always that theme, whatever the device says.
ALTER TABLE users
  ADD COLUMN theme_mode TEXT NOT NULL DEFAULT 'system'
  CHECK (theme_mode IN ('system', 'light', 'dark'));
