import express from 'express';
import type { Config } from './config.js';
import type { Db } from './db.js';
import type { Mailer } from './email/mailer.js';
import {
  handleErrors,
  HttpError,
  loadSession,
  requireJsonForWrites,
  requireUser,
} from './http.js';
import { databaseFileStore, type FileStore } from './files/file-store.js';
import { INVITATION_PHOTO_BODY_LIMIT } from './invitation-photos.js';
import type { PaymentProvider } from './payments/provider.js';
import { authRoutes } from './routes/auth.js';
import { budgetRoutes } from './routes/budget.js';
import { eventRoutes } from './routes/events.js';
import { giftRoutes } from './routes/gifts.js';
import { guestRoutes } from './routes/guests.js';
import { invitationPhotoRoutes } from './routes/invitation-photos.js';
import { notificationRoutes } from './routes/notifications.js';
import { storeRoutes } from './routes/store.js';

/**
 * The API as an Express app, so tests can call it without opening a port. Uploaded files go to
 * `files`: Cloudflare R2 on the Worker, the database itself where no bucket is set up.
 */
export function createApp(
  db: Db,
  config: Config,
  provider: PaymentProvider,
  mailer: Mailer,
  files: FileStore = databaseFileStore(db),
): express.Express {
  const app = express();
  app.disable('x-powered-by');
  // Behind a reverse proxy (nginx, Render...), take the visitor's address from it.
  app.set('trust proxy', 'loopback');

  // Liveness check for hosting and uptime tools. Before the session middleware on purpose,
  // so it never touches the database.
  app.get('/health', (_req, res) => {
    res.send('ok');
  });

  app.use(loadSession(db));
  app.use('/api/events', requireUser('couple', 'planner'), express.json({ limit: '15mb' }));
  // Photo uploads are larger than other requests; only signed-in managers may send them.
  app.use(
    ['/api/weddings/current/photos', '/api/weddings/current/design-images'],
    requireUser('couple', 'planner'),
    express.json({ limit: INVITATION_PHOTO_BODY_LIMIT }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(requireJsonForWrites);

  app.use('/api/auth', authRoutes(db, config, mailer));
  app.use('/api', eventRoutes(db));
  app.use('/api', budgetRoutes(db));
  app.use('/api', guestRoutes(db));
  app.use('/api', giftRoutes(db));
  app.use('/api', storeRoutes(db, config, provider, files));
  app.use('/api', invitationPhotoRoutes(db, files));
  app.use('/api', notificationRoutes(db));

  app.use('/api', () => {
    throw new HttpError(404, 'Not found.');
  });
  app.use(handleErrors);
  return app;
}
