import { Router } from 'express';
import type { Db } from '../db.js';
import {
  createGuest,
  createGuests,
  deleteGuests,
  guestView,
  listGuests,
  parseGuestInput,
  toggleCheckIn,
  updateGuest,
} from '../guests.js';
import { currentUser, HttpError, requireUser } from '../http.js';

const MAX_IMPORT = 200;
const MAX_DELETE = 500;

/** The planner's guest list. */
export function guestRoutes(db: Db): Router {
  const router = Router();
  const manager = requireUser('couple', 'planner');

  router.get('/guests', manager, async (_req, res) => {
    const rows = await listGuests(db, currentUser(res)!.weddingId);
    res.json(rows.map(guestView));
  });

  router.post('/guests', manager, async (req, res) => {
    const row = await createGuest(db, currentUser(res)!.weddingId, parseGuestInput(req.body));
    res.status(201).json(guestView(row));
  });

  router.post('/guests/import', manager, async (req, res) => {
    const list: unknown = req.body?.guests;
    if (!Array.isArray(list) || list.length === 0 || list.length > MAX_IMPORT) {
      throw new HttpError(400, `Send between 1 and ${MAX_IMPORT} guests at a time.`);
    }
    const inputs = list.map((entry) => parseGuestInput(entry));
    const rows = await createGuests(db, currentUser(res)!.weddingId, inputs);
    res.status(201).json(rows.map(guestView));
  });

  router.post('/guests/bulk-delete', manager, async (req, res) => {
    const list: unknown = req.body?.ids;
    if (!Array.isArray(list) || list.length === 0 || list.length > MAX_DELETE) {
      throw new HttpError(400, `Send between 1 and ${MAX_DELETE} guest ids.`);
    }
    const ids = list.map((value) => guestId(value));
    res.json({ deleted: await deleteGuests(db, currentUser(res)!.weddingId, ids) });
  });

  router.put('/guests/:id', manager, async (req, res) => {
    const row = await updateGuest(
      db,
      currentUser(res)!.weddingId,
      guestId(req.params['id']),
      parseGuestInput(req.body),
    );
    res.json(guestView(row));
  });

  router.delete('/guests/:id', manager, async (req, res) => {
    const deleted = await deleteGuests(db, currentUser(res)!.weddingId, [
      guestId(req.params['id']),
    ]);
    if (!deleted) {
      throw new HttpError(404, 'Guest not found.');
    }
    res.status(204).end();
  });

  router.post('/guests/:id/check-in', manager, async (req, res) => {
    const row = await toggleCheckIn(db, currentUser(res)!.weddingId, guestId(req.params['id']));
    res.json(guestView(row));
  });

  return router;
}

function guestId(value: unknown): number {
  const id = Number(value);
  if (!Number.isInteger(id) || id <= 0) {
    throw new HttpError(404, 'Guest not found.');
  }
  return id;
}