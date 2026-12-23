import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApi } from './helpers.js';

describe('theme mode', () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeAll(async () => {
    api = await createTestApi();
  });

  afterAll(() => api.db.close());

  it('starts every user on the system theme', async () => {
    const agent = await api.signIn('staff@vows.local', 'vows-staff');
    expect((await agent.get('/api/auth/me').expect(200)).body.themeMode).toBe('system');
  });

  it('lets each role choose its own theme, on every device', async () => {
    const laptop = await api.signIn('helper@vows.local', 'vows-helper');
    const phone = await api.signIn('helper@vows.local', 'vows-helper');
    // The phone's session is now remembered; the change must still reach it.
    await phone.get('/api/auth/me').expect(200);

    const switched = await laptop.put('/api/auth/me/theme').send({ themeMode: 'dark' }).expect(200);
    expect(switched.body).toMatchObject({ email: 'helper@vows.local', themeMode: 'dark' });
    expect((await phone.get('/api/auth/me').expect(200)).body.themeMode).toBe('dark');

    // Only that user's own theme changes.
    const admin = await api.signIn();
    expect((await admin.get('/api/auth/me').expect(200)).body.themeMode).toBe('system');

    await laptop.put('/api/auth/me/theme').send({ themeMode: 'system' }).expect(200);
  });

  it('refuses unknown themes and signed-out visitors', async () => {
    const admin = await api.signIn();
    await admin.put('/api/auth/me/theme').send({ themeMode: 'sepia' }).expect(400);
    await admin.put('/api/auth/me/theme').send({}).expect(400);
    await request(api.app).put('/api/auth/me/theme').send({ themeMode: 'dark' }).expect(401);
  });
});
