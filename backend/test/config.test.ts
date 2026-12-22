import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { connect } from '../src/db.js';
import { createMailer } from '../src/email/mailer.js';

describe('loadConfig', () => {
  it('requires a Neon PostgreSQL connection string', () => {
    expect(() => loadConfig({})).toThrow('DATABASE_URL is required');
  });

  it('builds email links from APP_URL, and needs it to send real emails in production', () => {
    const base = { DATABASE_URL: 'postgresql://x/y' };
    expect(loadConfig(base).appUrl).toBe('http://localhost:4200');
    expect(loadConfig({ ...base, APP_URL: 'https://vows.example/' }).appUrl).toBe(
      'https://vows.example',
    );
    const production = loadConfig({ ...base, NODE_ENV: 'production', RESEND_API_KEY: 're_x' });
    expect(() => createMailer(production)).toThrow('APP_URL is required');
  });

  it('does not connect to a local database when the URL is empty', async () => {
    await expect(connect({ databaseUrl: '' })).rejects.toThrow('DATABASE_URL is required');
  });
});
