import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApi } from './helpers.js';

describe('wedding gifts API', () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeEach(async () => {
    api = await createTestApi();
  });

  afterEach(() => api.db.close());

  it('creates, updates, thanks, and deletes gifts in the signed-in wedding', async () => {
    const agent = await api.signIn();
    const guest = (await agent.get('/api/guests').expect(200)).body[0];
    const guestOptions = (await agent.get('/api/gifts/guests').expect(200)).body;
    expect(guestOptions).toContainEqual({
      id: guest.id,
      name: guest.name,
      group: guest.group,
    });
    expect((await agent.get('/api/gifts').expect(200)).body).toEqual([]);

    const details = {
      guestId: guest.id,
      giverName: 'Name sent by the browser',
      type: 'Cash',
      amount: 125.5,
      currency: 'USD',
      item: '',
      receivedAt: '2026-10-21',
      recordedBy: 'Chanthy',
      thanked: false,
      notes: 'Received at the family dinner.',
    };
    const created = (
      await agent.post('/api/gifts').send(details).expect(201)
    ).body;
    expect(created).toMatchObject({
      ...details,
      giverName: guest.name,
      guestGroup: guest.group,
      id: expect.any(Number),
    });

    const updated = (
      await agent
        .put(`/api/gifts/${created.id}`)
        .send({ ...details, guestId: null, giverName: 'Aunt Sreymom', amount: 200 })
        .expect(200)
    ).body;
    expect(updated).toMatchObject({
      id: created.id,
      guestId: null,
      giverName: 'Aunt Sreymom',
      amount: 200,
    });

    const thanked = (
      await agent.patch(`/api/gifts/${created.id}/thank-you`).send({ thanked: true }).expect(200)
    ).body;
    expect(thanked.thanked).toBe(true);

    expect((await agent.get('/api/gifts').expect(200)).body).toEqual([thanked]);
    await agent.delete(`/api/gifts/${created.id}`).send({}).expect(204);
    expect((await agent.get('/api/gifts').expect(200)).body).toEqual([]);
  });

  it('allows family helpers but keeps gifts private from planners and unauthenticated users', async () => {
    await request(api.app).get('/api/gifts').expect(401);

    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    await planner.get('/api/gifts').expect(403);

    const helper = await api.signIn('helper@vows.local', 'vows-helper');
    expect((await helper.get('/api/gifts').expect(200)).body).toEqual([]);
  });

  it('rejects invalid values and guests from another wedding', async () => {
    const agent = await api.signIn();
    const guest = (await agent.get('/api/guests').expect(200)).body[0];
    const details = {
      guestId: guest.id,
      giverName: guest.name,
      type: 'Cash',
      amount: 50,
      currency: 'USD',
      item: '',
      receivedAt: '2026-10-21',
      recordedBy: '',
      thanked: false,
      notes: '',
    };

    await agent.post('/api/gifts').send({ ...details, receivedAt: '2026-02-31' }).expect(400);

    const [otherWedding] = await api.db.query<{ id: number }>(
      'INSERT INTO weddings (name) VALUES ($1) RETURNING id',
      ['Other wedding'],
    );
    const [otherGuest] = await api.db.query<{ id: number }>(
      `INSERT INTO guests (wedding_id, invitation_token, name)
       VALUES ($1, $2, $3) RETURNING id`,
      [otherWedding.id, 'other-wedding-guest', 'Not this wedding'],
    );
    await agent.post('/api/gifts').send({ ...details, guestId: otherGuest.id }).expect(400);
    expect((await agent.get('/api/gifts').expect(200)).body).toEqual([]);
  });
});
