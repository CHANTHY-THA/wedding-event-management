import { randomBytes } from 'node:crypto';
import type { Db } from './db.js';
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
  weddingId: number,
  body: unknown,
): Promise<InvitationPhoto> {
  const { id, key, name } = await storeImage(db, weddingId, 'album', body);
  return { id, name, url: invitationPhotoUrl(key) };
}

/**
 * Stores one design image, sent as `{ name, dataUrl }`, and returns its public address for the
 * design's settings. It stays until a saved design no longer uses it.
 */
export async function addDesignImage(
  db: Db,
  weddingId: number,
  body: unknown,
): Promise<{ url: string }> {
  const { key } = await storeImage(db, weddingId, 'design', body);
  return { url: invitationPhotoUrl(key) };
}

/**
 * Checks an upload and saves it, file included (`data`, as base64). The insert also checks the
 * limit, so two uploads at once cannot both take the last place.
 */
async function storeImage(
  db: Db,
  weddingId: number,
  kind: PhotoKind,
  body: unknown,
): Promise<{ id: number; key: string; name: string }> {
  const image = parseImageUpload(body);
  const key = randomBytes(18).toString('base64url');
  const limit = kind === 'album' ? MAX_INVITATION_PHOTOS : MAX_DESIGN_IMAGES;
  const [row] = await db.query<{ id: number }>(
    `INSERT INTO invitation_photos (wedding_id, key, name, content_type, kind, data)
     SELECT $1, $2, $3, $4, $5, $7
      WHERE (SELECT count(*) FROM invitation_photos
              WHERE wedding_id = $1 AND kind = $5) < $6
     RETURNING id`,
    [weddingId, key, image.name, image.contentType, kind, limit, image.bytes.toString('base64')],
  );
  if (!row) {
    throw new HttpError(
      409,
      kind === 'album'
        ? 'The invitation album is full. Remove a photo before adding another.'
        : 'Too many images waiting to be saved. Save the design, then try again.',
    );
  }
  return { id: row.id, key, name: image.name };
}

/**
 * Deletes the wedding's design images that `settings` (the saved design) no longer uses. Images
 * from the last hour are kept: one may be waiting in an editor (another tab) not saved yet.
 */
export async function pruneDesignImages(
  db: Db,
  weddingId: number,
  settings: Record<string, unknown>,
): Promise<void> {
  const prefix = invitationPhotoUrl('');
  const used = Object.values(settings)
    .filter((value): value is string => typeof value === 'string' && value.startsWith(prefix))
    .map((value) => value.slice(prefix.length));
  await db.query(
    `DELETE FROM invitation_photos
      WHERE wedding_id = $1 AND kind = 'design' AND NOT (key = ANY($2::text[]))
        AND created_at < now() - interval '1 hour'`,
    [weddingId, used],
  );
}

export async function removeInvitationPhoto(db: Db, weddingId: number, id: number): Promise<void> {
  const rows = await db.query(
    "DELETE FROM invitation_photos WHERE wedding_id = $1 AND id = $2 AND kind = 'album' RETURNING id",
    [weddingId, id],
  );
  if (!rows.length) {
    throw new HttpError(404, 'Photo not found.');
  }
}

/** The photo file behind a public address, for guests' browsers. */
export async function getInvitationPhotoFile(
  db: Db,
  key: string,
): Promise<{ contentType: string; bytes: Uint8Array }> {
  const [row] = await db.query<{ contentType: string; data: string }>(
    'SELECT content_type AS "contentType", data FROM invitation_photos WHERE key = $1',
    [key],
  );
  if (!row) {
    throw new HttpError(404, 'Photo not found.');
  }
  return { contentType: row.contentType, bytes: Buffer.from(row.data, 'base64') };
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
