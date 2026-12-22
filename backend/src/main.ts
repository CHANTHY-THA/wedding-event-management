import 'dotenv/config';
import { createApp } from './app.js';
import { loadConfig } from './config.js';
import { connect } from './db.js';
import { createMailer } from './email/mailer.js';
import { migrate } from './migrate.js';
import { createPaymentProvider } from './payments/index.js';
import { sweepOrders } from './store.js';

const config = loadConfig();
const db = await connect(config);
try {
  await db.query('SELECT 1');
  console.log('Database connection successful.');
} catch (error) {
  console.error('Database connection failed:', error instanceof Error ? error.message : error);
  throw error;
}

const applied = await migrate(db);
if (applied.length) {
  console.log(`Applied migrations: ${applied.join(', ')}`);
}

const provider = createPaymentProvider(config);
if (provider.testMode) {
  console.warn(`Payments: ${provider.name} (test mode, no real money). Never use this in production.`);
}

const mailer = createMailer(config);
if (!config.resendApiKey) {
  console.warn(
    config.production
      ? 'Email: RESEND_API_KEY is not set, so password reset emails cannot be sent.'
      : 'Email: RESEND_API_KEY is not set; emails (reset links too) are printed here instead.',
  );
}

const server = createApp(db, config, provider, mailer).listen(config.port, () => {
  console.log(`Vows API listening on http://localhost:${config.port}`);
});

// Catch payments that arrive while nobody has the checkout open.
// A failed sweep (for example a dropped database connection) must not crash the API.
const sweep = setInterval(() => {
  sweepOrders(db, provider).catch((error: unknown) => {
    console.error('Order sweep failed:', error instanceof Error ? error.message : error);
  });
}, 30_000);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    clearInterval(sweep);
    server.close(() => void db.close().then(() => process.exit(0)));
  });
}
