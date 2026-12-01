import { env } from 'cloudflare:workers';
import { handleAsNodeRequest } from 'cloudflare:node';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { connectWorkersPostgres } from './db-workers.js';
import { createPaymentProvider } from './payments/index.js';
import { sweepOrders } from './store.js';

const config = loadConfig({
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: env.HYPERDRIVE.connectionString,
});
const db = connectWorkersPostgres(env.HYPERDRIVE.connectionString);
const provider = createPaymentProvider(config);

createApp(db, config, provider).listen(3000);

export default {
  fetch(request: Request): Promise<Response> {
    return handleAsNodeRequest(3000, request);
  },
  // Runs every minute (Cron Trigger) in place of the 30-second timer in main.ts.
  async scheduled(_event: unknown, _env: unknown, ctx: { waitUntil(p: Promise<unknown>): void }) {
    ctx.waitUntil(
      sweepOrders(db, provider).catch((error: unknown) => {
        console.error('Order sweep failed:', error instanceof Error ? error.message : error);
      }),
    );
  },
};