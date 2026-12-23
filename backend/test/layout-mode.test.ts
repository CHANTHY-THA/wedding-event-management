import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApi } from './helpers.js';

describe('layout mode', () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeAll(async () => {
    api = await createTestApi();
  });

  afterAll(() => api.db.close());

  it('starts every user in the event workspace layout', async () => {
    const agent = await api.signIn('planner@vows.local', 'vows-planner');
    expect((await agent.get('/api/auth/me').expect(200)).body.layoutMode).toBe('workspace');
  });

  it('lets the admin switch their own layout, on every device', async () => {
    const laptop = await api.signIn();
    const phone = await api.signIn();
    // The phone's session is now remembered; the switch must still reach it.
    await phone.get('/api/auth/me').expect(200);

    const switched = await laptop
      .put('/api/auth/me/layout')
      .send({ layoutMode: 'sidebar' })
      .expect(200);
    expect(switched.body).toMatchObject({ email: 'admin@vows.local', layoutMode: 'sidebar' });

    expect((await phone.get('/api/auth/me').expect(200)).body.layoutMode).toBe('sidebar');
    const nextLogin = await api.signIn();
    expect((await nextLogin.get('/api/auth/me').expect(200)).body.layoutMode).toBe('sidebar');

    // Only the admin's own view changes.
    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    expect((await planner.get('/api/auth/me').expect(200)).body.layoutMode).toBe('workspace');

    await laptop.put('/api/auth/me/layout').send({ layoutMode: 'workspace' }).expect(200);
  });

  it('refuses other roles and unknown layouts', async () => {
    for (const [email, password] of [
      ['planner@vows.local', 'vows-planner'],
      ['staff@vows.local', 'vows-staff'],
      ['helper@vows.local', 'vows-helper'],
    ]) {
      const agent = await api.signIn(email, password);
      await agent.put('/api/auth/me/layout').send({ layoutMode: 'sidebar' }).expect(403);
    }
    const admin = await api.signIn();
    await admin.put('/api/auth/me/layout').send({ layoutMode: 'floating' }).expect(400);
  });
});
