import { env } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import type { Db } from './db.js';
import { connectWorkersPostgres } from './db-workers.js';
import { createMailer } from './email/mailer.js';
import { databaseFileStore, r2FileStore, type FileStore } from './files/file-store.js';
import { moveDatabasePhotos } from './invitation-photos.js';
import { createPaymentProvider } from './payments/index.js';
import { pruneNotifications } from './notifications.js';
import type { PaymentProvider } from './payments/provider.js';
import { sweepOrders } from './store.js';

interface Runtime {
  db: Db;
  provider: PaymentProvider;
  files: FileStore;
}

let runtime: Runtime | null = null;

/** Built on the first request: Workers forbid timers, randomness and I/O at global scope. */
function start(): Runtime {
  if (runtime) {
    return runtime;
  }
  const connectionString = env.HYPERDRIVE.connectionString;
  const config = loadConfig({
    ...process.env,
    NODE_ENV: 'production',
    DATABASE_URL: connectionString,
    ALLOW_SANDBOX_PAYMENTS: env.ALLOW_SANDBOX_PAYMENTS,
    RESEND_API_KEY: env.RESEND_API_KEY,
    EMAIL_FROM: env.EMAIL_FROM,
    APP_URL: env.APP_URL,
  });
  const db = connectWorkersPostgres(connectionString);
  const provider = createPaymentProvider(config);
  // Photos go to the R2 bucket once it is bound (wrangler.jsonc), else stay in the database.
  const files = env.FILES ? r2FileStore(env.FILES) : databaseFileStore(db);
  createApp(db, config, provider, createMailer(config), files).listen(3000);
  runtime = { db, provider, files };
  return runtime;
}

export default {
  fetch(request: Request): Promise<Response> {
    start();
    return handleAsNodeRequest(3000, request);
  },
  // Runs every minute (Cron Trigger) in place of the timers in main.ts.
  async scheduled(
    event: { scheduledTime: number },
    _env: unknown,
    ctx: { waitUntil(p: Promise<unknown>): void },
  ) {
    const { db, provider, files } = start();
    ctx.waitUntil(
      sweepOrders(db, provider).catch((error: unknown) => {
        console.error('Order sweep failed:', error instanceof Error ? error.message : error);
      }),
    );
    // Photos still kept in the database move to R2, a few each minute, until none are left.
    ctx.waitUntil(
      moveDatabasePhotos(db, files)
        .then((moved) => moved && console.log(`Moved ${moved} photos to ${files.name}.`))
        .catch((error: unknown) => {
          console.error('Moving photos failed:', error instanceof Error ? error.message : error);
        }),
    );
    // Old notifications: once an hour is plenty, so only on the hour's first run.
    if (new Date(event.scheduledTime).getUTCMinutes() === 0) {
      ctx.waitUntil(
        pruneNotifications(db).catch((error: unknown) => {
          console.error('Notification cleanup failed:', error instanceof Error ? error.message : error);
        }),
      );
    }
  },
};