-- The couple's pre-wedding photos, shown in the album of every guest's invitation.
-- Photos are shrunk in the browser before upload, so each is a few hundred KB; `data` holds the
-- file as base64 text (plain text works the same with every Postgres driver the API runs on).
-- `key` is the random, unguessable part of the photo's public address: guests load photos
-- without signing in, so ids that count up would let anyone list every wedding's photos.
CREATE TABLE invitation_photos (
  id INTEGER GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  wedding_id INTEGER NOT NULL REFERENCES weddings (id) ON DELETE CASCADE,
  key TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  content_type TEXT NOT NULL CHECK (content_type IN ('image/jpeg', 'image/png', 'image/webp')),
  data TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX invitation_photos_wedding_idx ON invitation_photos (wedding_id, id);
