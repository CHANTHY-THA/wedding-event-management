import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { connect } from '../src/db.js';

describe('loadConfig', () => {
  it('requires a Neon PostgreSQL connection string', () => {
    expect(() => loadConfig({})).toThrow('DATABASE_URL is required');
  });

  it('does not connect to a local database when the URL is empty', async () => {
    await expect(connect({ databaseUrl: '' })).rejects.toThrow('DATABASE_URL is required');
  });
});
