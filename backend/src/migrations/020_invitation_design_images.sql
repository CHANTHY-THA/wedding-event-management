-- Images of the invitation design (cover, background, location, gift QR codes) are stored
-- like the album photos, marked 'design' so they never count toward the album's limit.
-- A design image no longer used by the saved design is deleted when the design is saved.
ALTER TABLE invitation_photos
  ADD COLUMN kind TEXT NOT NULL DEFAULT 'album' CHECK (kind IN ('album', 'design'));

DROP INDEX invitation_photos_wedding_idx;
CREATE INDEX invitation_photos_wedding_idx ON invitation_photos (wedding_id, kind, id);
