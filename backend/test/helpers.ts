import request from 'supertest';
import { createApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Email, Mailer } from '../src/email/mailer.js';
import type { FileStore } from '../src/files/file-store.js';
import { migrate } from '../src/migrate.js';
import { SandboxProvider } from '../src/payments/sandbox.js';
import { seedDemo } from '../src/seed.js';
import { connectTestDatabase } from './test-db.js';

/**
 * A fresh in-memory database with the demo wedding, and the API on top of it. Uploaded files go
 * to `files` when given (an R2 stand-in), else into the database as on a server without a bucket.
 */
export async function createTestApi(options: { files?: FileStore } = {}) {
  const config = loadConfig({ DATABASE_URL: 'postgresql://test.invalid/vows' });
  const db = await connectTestDatabase();
  await migrate(db);
  await seedDemo(db);
  const provider = new SandboxProvider();
  /** Emails the API "sent", newest last. */
  const sentEmails: Email[] = [];
  const mailer: Mailer = {
    send: (email) => {
      sentEmails.push(email);
      return Promise.resolve();
    },
  };
  const app = createApp(db, config, provider, mailer, options.files);

  /** A client that keeps cookies between requests, signed in as `email`. */
  const signIn = async (email = 'admin@vows.local', password = 'vows-admin') => {
    const agent = request.agent(app);
    await agent.post('/api/auth/login').send({ email, password }).expect(200);
    return agent;
  };

  return { app, db, config, provider, sentEmails, signIn };
}
