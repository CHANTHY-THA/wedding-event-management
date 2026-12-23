import { randomBytes } from 'node:crypto';
import type { Db } from './db.js';
import type { FileStore } from './files/file-store.js';
import { HttpError } from './http.js';

/** Most photos one wedding's invitation album holds (the frontend's MAX_GALLERY_PHOTOS). */
export const MAX_INVITATION_PHOTOS = 6;
/**
 * Largest photo file accepted. The browser shrinks photos to about 1600 px before uploading,
 * which is well under this; the limit stops anything else from filling the storage.
 */
export const MAX_INVITATION_PHOTO_BYTES = 3 * 1024 * 1024;
/**
 * Most design images (cover, background, location, two gift QR codes) one wedding keeps,
 * counting ones uploaded but not saved yet. Saving the design deletes the unused ones.
 */
export const MAX_DESIGN_IMAGES = 30;
/** Request body limit for an upload: the file as base64 (4/3 of its size) plus its name. */
export const INVITATION_PHOTO_BODY_LIMIT = '5mb';
/** Photos moved from the database to the file store per run of `moveDatabasePhotos`. */
export const PHOTOS_MOVED_PER_RUN = 20;

const NAME_MAX_LENGTH = 200;
const DATA_URL = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/;

type PhotoKind = 'album' | 'design';

export interface InvitationPhoto {
  id: number;
  name: string;
  url: string;
}

/** The public address a photo is served from; see `getInvitationPhotoFile`. */
export const invitationPhotoUrl = (key: string) => `/api/public/invitation-photos/${key}`;

export async function listInvitationPhotos(db: Db, weddingId: number): Promise<InvitationPhoto[]> {
  const rows = await db.query<{ id: number; name: string; key: string }>(
    "SELECT id, name, key FROM invitation_photos WHERE wedding_id = $1 AND kind = 'album' ORDER BY id",
    [weddingId],
  );
  return rows.map(({ id, name, key }) => ({ id, name, url: invitationPhotoUrl(key) }));
}

/** Adds one photo, sent as `{ name, dataUrl }`. Refused once the album is full. */
export async function addInvitationPhoto(
  db: Db,
  files: FileStore,
  weddingId: number,
  body: unknown,
): Promise<InvitationPhoto> {
  const { id, key, name } = await storeImage(db, files, weddingId, 'album', body);
  return { id, name, url: invitationPhotoUrl(key) };
}

/**
 * Stores one design image, sent as `{ name, dataUrl }`, and returns its public address for the
 * design's settings. It stays until a saved design no longer uses it.
 */
export async function addDesignImage(
  db: Db,
  files: FileStore,
  weddingId: number,
  body: unknown,
): Promise<{ url: string }> {
  const { key } = await storeImage(db, files, weddingId, 'design', body);
  return { url: invitationPhotoUrl(key) };
}

/**
 * Checks an upload, records it, then stores its file. The row comes first: its insert also
 * checks the limit, so two uploads at once cannot both take the last place. If the file cannot
 * be stored, the row is taken back.
 */
async function storeImage(
  db: Db,
  files: FileStore,
  weddingId: number,
  kind: PhotoKind,
  body: unknown,
): Promise<{ id: number; key: string; name: string }> {
  const image = parseImageUpload(body);
  const key = randomBytes(18).toString('base64url');
  const limit = kind === 'album' ? MAX_INVITATION_PHOTOS : MAX_DESIGN_IMAGES;
  const [row] = await db.query<{ id: number }>(
    `INSERT INTO invitation_photos (wedding_id, key, name, content_type, kind)
     SELECT $1, $2, $3, $4, $5
      WHERE (SELECT count(*) FROM invitation_photos
              WHERE wedding_id = $1 AND kind = $5) < $6
     RETURNING id`,
    [weddingId, key, image.name, image.contentType, kind, limit],
  );
  if (!row) {
    throw new HttpError(
      409,
      kind === 'album'
        ? 'The invitation album is full. Remove a photo before adding another.'
        : 'Too many images waiting to be saved. Save the design, then try again.',
    );
  }
  try {
    await files.put(key, { bytes: image.bytes, contentType: image.contentType });
  } catch (error) {
    await db.query('DELETE FROM invitation_photos WHERE id = $1', [row.id]);
    console.error(`Could not store a photo (${files.name}):`, error instanceof Error ? error.message : error);
    throw new HttpError(503, 'The photo could not be saved. Please try again.');
  }
  return { id: row.id, key, name: image.name };
}

/**
 * Deletes the wedding's design images that `settings` (the saved design) no longer uses. Images
 * from the last hour are kept: one may be waiting in an editor (another tab) not saved yet.
 */
export async function pruneDesignImages(
  db: Db,
  files: FileStore,
  weddingId: number,
  settings: Record<string, unknown>,
): Promise<void> {
  const prefix = invitationPhotoUrl('');
  const used = Object.values(settings)
    .filter((value): value is string => typeof value === 'string' && value.startsWith(prefix))
    .map((value) => value.slice(prefix.length));
  const removed = await db.query<{ key: string }>(
    `DELETE FROM invitation_photos
      WHERE wedding_id = $1 AND kind = 'design' AND NOT (key = ANY($2::text[]))
        AND created_at < now() - interval '1 hour'
      RETURNING key`,
    [weddingId, used],
  );
  await deleteFiles(files, removed.map((row) => row.key));
}

export async function removeInvitationPhoto(
  db: Db,
  files: FileStore,
  weddingId: number,
  id: number,
): Promise<void> {
  const rows = await db.query<{ key: string }>(
    "DELETE FROM invitation_photos WHERE wedding_id = $1 AND id = $2 AND kind = 'album' RETURNING key",
    [weddingId, id],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Photo not found.');
  }
  await deleteFiles(files, rows.map((row) => row.key));
}

/**
 * Deletes stored files whose rows are already gone. A failure only leaves an unused file behind
 * (its address no longer works, as the row is gone), so it is logged, never shown to the user.
 */
async function deleteFiles(files: FileStore, keys: string[]): Promise<void> {
  try {
    await files.delete(keys);
  } catch (error) {
    console.error(`Could not delete photo files (${files.name}):`, error instanceof Error ? error.message : error);
  }
}

/**
 * The photo file behind a public address, for guests' browsers. Only photos with a row are
 * served, so a removed photo stops working even if its file is still in storage. Photos still
 * kept in the database (`data`) are served from there.
 */
export async function getInvitationPhotoFile(
  db: Db,
  files: FileStore,
  key: string,
): Promise<{ contentType: string; bytes: Uint8Array }> {
  const [row] = await db.query<{ contentType: string; data: string | null }>(
    'SELECT content_type AS "contentType", data FROM invitation_photos WHERE key = $1',
    [key],
  );
  if (!row) {
    throw new HttpError(404, 'Photo not found.');
  }
  if (row.data) {
    return { contentType: row.contentType, bytes: Buffer.from(row.data, 'base64') };
  }
  const file = await files.get(key);
  if (!file) {
    throw new HttpError(404, 'Photo not found.');
  }
  return { contentType: row.contentType, bytes: file.bytes };
}

/**
 * Moves photos still kept in the database to the file store, a few at a time (the Worker's
 * minute job calls this once R2 is connected). Each is copied first, then its database copy
 * cleared, so a failure part way loses nothing: it is simply tried again next time.
 * Returns how many were moved.
 */
export async function moveDatabasePhotos(
  db: Db,
  files: FileStore,
  limit = PHOTOS_MOVED_PER_RUN,
): Promise<number> {
  if (files.name === 'database') {
    return 0;
  }
  const rows = await db.query<{ id: number; key: string; contentType: string; data: string }>(
    `SELECT id, key, content_type AS "contentType", data FROM invitation_photos
      WHERE data IS NOT NULL ORDER BY id LIMIT $1`,
    [limit],
  );
  let moved = 0;
  for (const row of rows) {
    await files.put(row.key, {
      bytes: Buffer.from(row.data, 'base64'),
      contentType: row.contentType,
    });
    await db.query('UPDATE invitation_photos SET data = NULL WHERE id = $1', [row.id]);
    moved += 1;
  }
  return moved;
}

/** Checks an upload `{ name, dataUrl }`: a real JPG, PNG or WebP image of a sensible size. */
function parseImageUpload(body: unknown): { name: string; contentType: string; bytes: Buffer } {
  const input = (typeof body === 'object' && body !== null ? body : {}) as Record<string, unknown>;
  const name = typeof input['name'] === 'string' ? input['name'].trim() : '';
  if (!name || name.length > NAME_MAX_LENGTH) {
    throw new HttpError(400, 'Give the photo a name of up to 200 characters.');
  }
  const match = typeof input['dataUrl'] === 'string' ? DATA_URL.exec(input['dataUrl']) : null;
  if (!match) {
    throw new HttpError(400, 'Send the photo as a JPG, PNG or WebP image.');
  }
  const [, contentType, data] = match;
  const bytes = Buffer.from(data, 'base64');
  if (!bytes.length || bytes.length > MAX_INVITATION_PHOTO_BYTES) {
    throw new HttpError(413, 'This photo is too large.');
  }
  if (!looksLike(contentType, bytes)) {
    throw new HttpError(400, 'This file is not a valid image.');
  }
  return { name, contentType, bytes };
}

/** Checks the file's first bytes match its declared type, so only real images are stored. */
function looksLike(contentType: string, bytes: Buffer): boolean {
  switch (contentType) {
    case 'image/jpeg':
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    case 'image/png':
      return bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/webp':
      return bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP';
    default:
      return false;
  }
}
