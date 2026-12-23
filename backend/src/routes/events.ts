import { Router } from 'express';
import type { Db } from '../db.js';
import {
  addWeddingEventManager,
  createWeddingEvent,
  deleteWeddingEvent,
  listWeddingEvents,
  parseWeddingEvent,
  removeWeddingEventManager,
  setWeddingEventArchived,
  updateWeddingEvent,
} from '../events.js';
import { currentUser, HttpError, requireUser } from '../http.js';
import { expandMapLink } from '../map-links.js';

/** The event from the request, with a short Google Maps link expanded to its exact pin. */
async function readEvent(body: unknown) {
  const input = parseWeddingEvent(body);
  return { ...input, mapUrl: await expandMapLink(input.mapUrl) };
}

/** Wedding-scoped event CRUD and management for couples and planners. */
export function eventRoutes(db: Db): Router {
  const router = Router();
  const manager = requireUser('couple', 'planner');

  router.get('/events', manager, async (_req, res) => {
    res.json(await listWeddingEvents(db, currentUser(res)!.weddingId));
  });

  router.post('/events', manager, async (req, res) => {
    const event = await createWeddingEvent(
      db,
      currentUser(res)!.weddingId,
      await readEvent(req.body),
    );
    res.status(201).json(event);
  });

  router.put('/events/:id', manager, async (req, res) => {
    res.json(
      await updateWeddingEvent(
        db,
        currentUser(res)!.weddingId,
        eventId(req.params['id']),
        await readEvent(req.body),
      ),
    );
  });

  router.patch('/events/:id/archive', manager, async (req, res) => {
    const archived = req.body?.archived;
    if (typeof archived !== 'boolean') {
      throw new HttpError(400, 'Archived must be true or false.');
    }
    res.json(
      await setWeddingEventArchived(
        db,
        currentUser(res)!.weddingId,
        eventId(req.params['id']),
        archived,
      ),
    );
  });

  router.post('/events/:id/managers', manager, async (req, res) => {
    res.json(
      await addWeddingEventManager(
        db,
        currentUser(res)!.weddingId,
        eventId(req.params['id']),
        req.body?.email,
      ),
    );
  });

  router.delete('/events/:id/managers', manager, async (req, res) => {
    res.json(
      await removeWeddingEventManager(
        db,
        currentUser(res)!.weddingId,
        eventId(req.params['id']),
        req.body?.email,
      ),
    );
  });

  router.delete('/events/:id', manager, async (req, res) => {
    await deleteWeddingEvent(db, currentUser(res)!.weddingId, eventId(req.params['id']));
    res.status(204).end();
  });

  return router;
}

function eventId(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 80) {
    throw new HttpError(404, 'Event not found.');
  }
  return value;
}
