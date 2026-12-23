import { Router } from 'express';
import type { Db } from '../db.js';
import {
  createGift,
  deleteGift,
  listGiftGuests,
  listGifts,
  parseGiftInput,
  setGiftThanked,
  updateGift,
} from '../gifts.js';
import { currentUser, HttpError, requireUser } from '../http.js';
import { createNotification } from '../notifications.js';

/** Private gift records managed by the couple and family helpers. */
export function giftRoutes(db: Db): Router {
  const router = Router();
  const manager = requireUser('couple', 'helper');

  router.get('/gifts/guests', manager, async (_req, res) => {
    res.json(await listGiftGuests(db, currentUser(res)!.weddingId));
  });

  router.get('/gifts', manager, async (_req, res) => {
    res.json(await listGifts(db, currentUser(res)!.weddingId));
  });

  router.post('/gifts', manager, async (req, res) => {
    const user = currentUser(res)!;
    const record = await createGift(db, user.weddingId, parseGiftInput(req.body));
    // The couple sees what helpers record at the door; their own entries need no alert.
    if (user.role === 'helper') {
      await createNotification(
        db,
        user.weddingId,
        'gift',
        {
          giftId: record.id,
          giverName: record.giverName,
          type: record.type,
          amount: record.amount,
          currency: record.currency,
          item: record.item,
          recordedBy: record.recordedBy || user.name,
        },
        user.userId,
      );
    }
    res.status(201).json(record);
  });

  router.put('/gifts/:id', manager, async (req, res) => {
    res.json(
      await updateGift(
        db,
        currentUser(res)!.weddingId,
        giftId(req.params['id']),
        parseGiftInput(req.body),
      ),
    );
  });

  router.patch('/gifts/:id/thank-you', manager, async (req, res) => {
    const thanked = req.body?.thanked;
    if (typeof thanked !== 'boolean') {
      throw new HttpError(400, 'Thank-you status must be true or false.');
    }
    res.json(
      await setGiftThanked(db, currentUser(res)!.weddingId, giftId(req.params['id']), thanked),
    );
  });

  router.delete('/gifts/:id', manager, async (req, res) => {
    await deleteGift(db, currentUser(res)!.weddingId, giftId(req.params['id']));
    res.status(204).end();
  });

  return router;
}

function giftId(value: unknown): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(404, 'Gift not found.');
  }
  return id;
}
