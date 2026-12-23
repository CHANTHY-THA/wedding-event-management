-- How each user moves around the planner app:
--   'workspace': pick an event, then tabs across the top (/events, /event/:id). The default.
--   'sidebar':   one menu down the left side (/dashboard, /guests, /budget...).
ALTER TABLE users
  ADD COLUMN layout_mode TEXT NOT NULL DEFAULT 'workspace'
  CHECK (layout_mode IN ('workspace', 'sidebar'));
