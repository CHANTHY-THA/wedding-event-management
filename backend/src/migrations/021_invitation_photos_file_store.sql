-- Photo files move out of the database into file storage (Cloudflare R2, see src/files):
-- `data` is now only set for files kept in the database itself (no bucket set up, or photos
-- not moved yet). Rows still describe every photo: owner, name, type, and its storage key.
ALTER TABLE invitation_photos ALTER COLUMN data DROP NOT NULL;

-- Finds the photos still waiting to be moved to the bucket.
CREATE INDEX invitation_photos_in_database_idx ON invitation_photos (id) WHERE data IS NOT NULL;
