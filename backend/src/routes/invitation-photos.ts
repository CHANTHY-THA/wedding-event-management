import { Router } from 'express';
import type { Db } from '../db.js';
import type { FileStore } from '../files/file-store.js';
import { currentUser, HttpError, requireUser } from '../http.js';
import {
  addDesignImage,
  addInvitationPhoto,
  getInvitationPhotoFile,
  listInvitationPhotos,
  removeInvitationPhoto,
} from '../invitation-photos.js';

/**
 * The invitation album's photos and the design's images: managed by the couple and planner,
 * shown to every guest. The files themselves live in `files` (R2, or the database).
 */
export function invitationPhotoRoutes(db: Db, files: FileStore): Router {
  const router = Router();
  const manager = requireUser('couple', 'planner');

  router.get('/weddings/current/photos', manager, async (_req, res) => {
    res.json(await listInvitationPhotos(db, currentUser(res)!.weddingId));
  });

  router.post('/weddings/current/photos', manager, async (req, res) => {
    res.status(201).json(await addInvitationPhoto(db, files, currentUser(res)!.weddingId, req.body));
  });

  // An image for the invitation design (cover, background, location, gift QR codes).
  router.post('/weddings/current/design-images', manager, async (req, res) => {
    res.status(201).json(await addDesignImage(db, files, currentUser(res)!.weddingId, req.body));
  });

  router.delete('/weddings/current/photos/:id', manager, async (req, res) => {
    const id = Number(req.params['id']);
    if (!Number.isInteger(id) || id <= 0) {
      throw new HttpError(404, 'Photo not found.');
    }
    await removeInvitationPhoto(db, files, currentUser(res)!.weddingId, id);
    res.status(204).end();
  });

  // Public, like the invitation itself. The key is random and a photo's file never changes
  // (a new upload gets a new key), so browsers may keep it for a year.
  router.get('/public/invitation-photos/:key', async (req, res) => {
    const key = String(req.params['key']);
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(key)) {
      throw new HttpError(404, 'Photo not found.');
    }
    const { contentType, bytes } = await getInvitationPhotoFile(db, files, key);
    res
      .set({
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      })
      .send(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  });

  return router;
}
