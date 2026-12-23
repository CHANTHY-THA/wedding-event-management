import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pruneNotifications } from '../src/notifications.js';
import { createTestApi } from './helpers.js';

describe('notifications', () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeAll(async () => {
    api = await createTestApi();
  });

  afterAll(() => api.db.close());

  const rsvp = (body: object) =>
    request(api.app).post('/api/public/invitations/a7d4e2c9f0614b83/rsvp').send(body);

  it('tells the couple and the planner when a guest answers, and when they change it', async () => {
    const admin = await api.signIn();
    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    expect((await admin.get('/api/notifications').expect(200)).body).toEqual({ unread: 0, items: [] });

    await rsvp({ status: 'Confirmed', attendees: 1, mealChoice: '' }).expect(204);
    await rsvp({ status: 'Declined', attendees: 0, mealChoice: '' }).expect(204);

    for (const agent of [admin, planner]) {
      const { body } = await agent.get('/api/notifications').expect(200);
      expect(body.unread).toBe(2);
      expect(body.items).toMatchObject([
        {
          kind: 'rsvp',
          read: false,
          data: { guestName: 'Kimhong & Sreypich', status: 'Declined', attendees: 0, changed: true },
        },
        {
          kind: 'rsvp',
          data: { guestName: 'Kimhong & Sreypich', status: 'Confirmed', attendees: 1, changed: false },
        },
      ]);
      expect(body.items[0].createdAt).toEqual(expect.any(String));
    }
  });

  it('keeps read state per person', async () => {
    const admin = await api.signIn();
    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    const [newest] = (await admin.get('/api/notifications').expect(200)).body.items;

    const afterOne = await admin.post('/api/notifications/read').send({ ids: [newest.id] }).expect(200);
    expect(afterOne.body.unread).toBe(1);
    expect(afterOne.body.items[0].read).toBe(true);
    // The planner's own copy is still unread.
    expect((await planner.get('/api/notifications').expect(200)).body.unread).toBe(2);

    const afterAll = await admin.post('/api/notifications/read').send({ all: true }).expect(200);
    expect(afterAll.body.unread).toBe(0);
  });

  it("tells the couple about gifts helpers record, but not about the couple's own", async () => {
    const admin = await api.signIn();
    await admin.post('/api/notifications/read').send({ all: true }).expect(200);
    const gift = {
      guestId: null,
      giverName: 'Uncle Sok',
      type: 'Cash',
      amount: 100,
      currency: 'USD',
      item: '',
      receivedAt: '2028-01-08',
      recordedBy: '',
      thanked: false,
      notes: '',
    };

    const helper = await api.signIn('helper@vows.local', 'vows-helper');
    await helper.post('/api/gifts').send(gift).expect(201);
    await admin.post('/api/gifts').send({ ...gift, giverName: 'Recorded by the couple' }).expect(201);

    const { body } = await admin.get('/api/notifications').expect(200);
    expect(body.unread).toBe(1);
    expect(body.items[0]).toMatchObject({
      kind: 'gift',
      data: { giverName: 'Uncle Sok', type: 'Cash', amount: 100, currency: 'USD', recordedBy: 'Aunt Sreymom' },
    });

    // The gift book is private to the couple: the planner is not told.
    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    const plannerView = (await planner.get('/api/notifications').expect(200)).body;
    expect(plannerView.items.some((item: { kind: string }) => item.kind === 'gift')).toBe(false);
  });

  it('announces a paid template purchase', async () => {
    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    await planner.post('/api/notifications/read').send({ all: true }).expect(200);
    const order = await planner.post('/api/orders').send({ templateId: 'royal' }).expect(201);
    await planner.post(`/api/orders/${order.body.id}/simulate-payment`).send({}).expect(200);

    const { body } = await planner.get('/api/notifications').expect(200);
    expect(body.items[0]).toMatchObject({
      kind: 'template-paid',
      read: false,
      data: { templateId: 'royal', templateName: 'Royal night gold' },
    });
  });

  it('is only for the couple and the planner, and checks what it is sent', async () => {
    for (const [email, password] of [
      ['staff@vows.local', 'vows-staff'],
      ['helper@vows.local', 'vows-helper'],
    ]) {
      const agent = await api.signIn(email, password);
      await agent.get('/api/notifications').expect(403);
    }
    await request(api.app).get('/api/notifications').expect(401);

    const admin = await api.signIn();
    await admin.post('/api/notifications/read').send({ ids: ['1'] }).expect(400);
    await admin.post('/api/notifications/read').send({}).expect(400);
  });

  it('writes no notification when the reply is refused', async () => {
    const admin = await api.signIn();
    await admin.post('/api/notifications/read').send({ all: true }).expect(200);
    // More guests than the invitation allows: rejected before anything is saved.
    await rsvp({ status: 'Confirmed', attendees: 99, mealChoice: '' }).expect(400);
    expect((await admin.get('/api/notifications').expect(200)).body.unread).toBe(0);
  });

  it('deletes notifications after 90 days, with their read marks', async () => {
    const admin = await api.signIn();
    const [wedding] = await api.db.query<{ id: number }>(
      `SELECT wedding_id AS id FROM wedding_members m JOIN users u ON u.id = m.user_id
        WHERE u.email = 'admin@vows.local'`,
    );
    const [old] = await api.db.query<{ id: number }>(
      `INSERT INTO notifications (wedding_id, kind, data, created_at)
       VALUES ($1, 'rsvp', '{}', now() - interval '91 days') RETURNING id`,
      [wedding.id],
    );
    const [recent] = await api.db.query<{ id: number }>(
      `INSERT INTO notifications (wedding_id, kind, data, created_at)
       VALUES ($1, 'rsvp', '{}', now() - interval '89 days') RETURNING id`,
      [wedding.id],
    );
    await admin.post('/api/notifications/read').send({ ids: [old.id] }).expect(200);

    expect(await pruneNotifications(api.db)).toBe(1);
    const left = await api.db.query<{ id: number }>('SELECT id FROM notifications WHERE id = ANY($1::int[])', [
      [old.id, recent.id],
    ]);
    expect(left).toEqual([{ id: recent.id }]);
    const reads = await api.db.query('SELECT 1 FROM notification_reads WHERE notification_id = $1', [old.id]);
    expect(reads).toEqual([]);
  });

  it("never shows another wedding's notifications", async () => {
    const [other] = await api.db.query<{ id: number }>(
      'INSERT INTO weddings (name) VALUES ($1) RETURNING id',
      ['Other wedding'],
    );
    const [foreign] = await api.db.query<{ id: number }>(
      `INSERT INTO notifications (wedding_id, kind, data)
       VALUES ($1, 'rsvp', '{"guestName": "Guest of another wedding"}') RETURNING id`,
      [other.id],
    );
    const admin = await api.signIn();
    const { body } = await admin.get('/api/notifications').expect(200);
    expect(body.items.some((item: { id: number }) => item.id === foreign.id)).toBe(false);
    expect(JSON.stringify(body)).not.toContain('Guest of another wedding');

    // Marking "all" read never touches another wedding's notifications either.
    await admin.post('/api/notifications/read').send({ all: true, ids: [foreign.id] }).expect(200);
    await admin.post('/api/notifications/read').send({ ids: [foreign.id] }).expect(200);
    expect(
      await api.db.query('SELECT 1 FROM notification_reads WHERE notification_id = $1', [foreign.id]),
    ).toEqual([]);
  });
});
