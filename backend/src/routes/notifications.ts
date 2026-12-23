import { Router } from 'express';
import type { Db } from '../db.js';
import { currentUser, requireUser } from '../http.js';
import { listNotifications, markNotificationsRead, parseReadRequest } from '../notifications.js';

/** The bell: what happened on the wedding, for the couple and their planner. */
export function notificationRoutes(db: Db): Router {
  const router = Router();
  const manager = requireUser('couple', 'planner');

  router.get('/notifications', manager, async (_req, res) => {
    res.json(await listNotifications(db, currentUser(res)!));
  });

  router.post('/notifications/read', manager, async (req, res) => {
    const user = currentUser(res)!;
    await markNotificationsRead(db, user, parseReadRequest(req.body));
    res.json(await listNotifications(db, user));
  });

  return router;
}
