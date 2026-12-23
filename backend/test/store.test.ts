import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hashPassword } from '../src/auth/passwords.js';
import { sweepOrders } from '../src/store.js';
import { createTestApi } from './helpers.js';

describe('template store', () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeEach(async () => {
    api = await createTestApi();
  });

  afterEach(() => api.db.close());

  const owned = async (agent: Awaited<ReturnType<typeof api.signIn>>) =>
    (await agent.get('/api/templates').expect(200)).body.templates
      .filter((template: { owned: boolean }) => template.owned)
      .map((template: { id: string }) => template.id);

  it('lists the catalogue with the free template owned and in use', async () => {
    const agent = await api.signIn('planner@vows.local', 'vows-planner');
    const { body } = await agent.get('/api/templates').expect(200);

    expect(body.activeTemplateId).toBe('split');
    expect(body.templates.map((template: { id: string }) => template.id)).toEqual([
      'split',
      'overlay',
      'floral',
      'royal',
      'watercolor',
    ]);
    expect(body.templates[3]).toMatchObject({ id: 'royal', priceCents: 2549, listPriceCents: 2999, owned: false });
    expect(await owned(agent)).toEqual(['split', 'watercolor']);
  });

  it('buys a template, then shows it on the guests’ invitation pages', async () => {
    const agent = await api.signIn('planner@vows.local', 'vows-planner');
    // A price sent by the browser is ignored; the server charges the catalogue price.
    const created = await agent.post('/api/orders').send({ templateId: 'royal', amountCents: 1 }).expect(201);
    expect(created.body).toMatchObject({
      reference: expect.stringMatching(/^VW-[0-9A-F]{8}$/),
      templateId: 'royal',
      amountCents: 2549,
      currency: 'USD',
      status: 'pending',
      qrString: expect.stringContaining(created.body.reference),
      testMode: true,
    });

    expect((await agent.get(`/api/orders/${created.body.id}`)).body.status).toBe('pending');
    // Not paid yet: the template cannot be used.
    await agent.put('/api/weddings/current/template').send({ templateId: 'royal' }).expect(403);

    const paid = await agent.post(`/api/orders/${created.body.id}/simulate-payment`).send({}).expect(200);
    expect(paid.body).toMatchObject({ status: 'paid', qrString: null, paidAt: expect.any(String) });
    expect(await owned(agent)).toEqual(['split', 'royal', 'watercolor']);

    await agent.put('/api/weddings/current/template').send({ templateId: 'royal' }).expect(200);
    const invitation = await request(api.app).get('/api/public/invitations/a7d4e2c9f0614b83').expect(200);
    expect(invitation.body).toMatchObject({
      templateId: 'royal',
      guest: {
        name: 'Kimhong & Sreypich',
        partySize: 1,
        rsvp: 'Pending',
        attendingCount: 0,
        mealChoice: '',
        wish: "",
      },
    });
  });

  it('refuses to sell a template the wedding already owns', async () => {
    const agent = await api.signIn('planner@vows.local', 'vows-planner');
    await agent.post('/api/orders').send({ templateId: 'split' }).expect(409);
    await agent.post('/api/orders').send({ templateId: 'nope' }).expect(404);
  });

  it('lets the couple use premium templates and requires planner purchases', async () => {
    const couple = await api.signIn();
    expect(await owned(couple)).toEqual(['split', 'overlay', 'floral', 'royal', 'watercolor']);
    await couple.put('/api/weddings/current/template').send({ templateId: 'royal' }).expect(200);
    await couple.post('/api/orders').send({ templateId: 'royal' }).expect(409);

    const staff = await api.signIn('staff@vows.local', 'vows-staff');
    await staff.post('/api/orders').send({ templateId: 'royal' }).expect(403);
    await staff.get('/api/templates').expect(403);
    await request(api.app).post('/api/orders').send({ templateId: 'royal' }).expect(401);

    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    await planner.post('/api/orders').send({ templateId: 'royal' }).expect(201);
  });

  it('keeps each wedding’s orders private', async () => {
    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    const order = (await planner.post('/api/orders').send({ templateId: 'floral' })).body;

    const [other] = await api.db.query<{ id: number }>(
      `INSERT INTO weddings (name) VALUES ('Another wedding') RETURNING id`,
    );
    const [user] = await api.db.query<{ id: number }>(
      `INSERT INTO users (email, name, password_hash) VALUES ('other@vows.local', 'Other', $1) RETURNING id`,
      [await hashPassword('other-pass')],
    );
    await api.db.query(`INSERT INTO wedding_members VALUES ($1, $2, 'couple')`, [other.id, user.id]);
    const stranger = await api.signIn('other@vows.local', 'other-pass');

    await stranger.get(`/api/orders/${order.id}`).expect(404);
    await stranger.post(`/api/orders/${order.id}/simulate-payment`).send({}).expect(404);
  });

  it('holds a payment for review when the amount does not match', async () => {
    const agent = await api.signIn('planner@vows.local', 'vows-planner');
    const order = (await agent.post('/api/orders').send({ templateId: 'royal' })).body;
    api.provider.simulatePayment(`sandbox-${order.reference}`, 100, 'USD');

    const checked = await agent.get(`/api/orders/${order.id}`).expect(200);
    expect(checked.body.status).toBe('review');
    expect(await owned(agent)).toEqual(['split', 'watercolor']);
    const [event] = await api.db.query<{ kind: string }>(
      'SELECT kind FROM payment_events WHERE order_id = $1 ORDER BY id DESC LIMIT 1',
      [order.id],
    );
    expect(event.kind).toBe('amount-mismatch');
  });

  it('expires an unpaid order but still accepts a late payment', async () => {
    const agent = await api.signIn('planner@vows.local', 'vows-planner');
    const order = (await agent.post('/api/orders').send({ templateId: 'overlay' })).body;
    await api.db.query(`UPDATE orders SET expires_at = now() - interval '5 minutes' WHERE id = $1`, [order.id]);

    const expired = await agent.get(`/api/orders/${order.id}`).expect(200);
    expect(expired.body).toMatchObject({ status: 'expired', qrString: null });

    api.provider.simulatePayment(`sandbox-${order.reference}`, 1299, 'USD');
    await sweepOrders(api.db, api.provider);
    expect((await agent.get(`/api/orders/${order.id}`)).body.status).toBe('paid');
    expect(await owned(agent)).toContain('overlay');
  });

  it('grants a template once even when the payment is seen several times', async () => {
    const agent = await api.signIn('planner@vows.local', 'vows-planner');
    const order = (await agent.post('/api/orders').send({ templateId: 'floral' })).body;
    api.provider.simulatePayment(`sandbox-${order.reference}`, 999, 'USD');

    await Promise.all([
      agent.get(`/api/orders/${order.id}`),
      agent.get(`/api/orders/${order.id}`),
      sweepOrders(api.db, api.provider),
    ]);

    const grants = await api.db.query('SELECT 1 FROM entitlements WHERE template_id = $1', ['floral']);
    const paidEvents = await api.db.query(`SELECT 1 FROM payment_events WHERE order_id = $1 AND kind = 'paid'`, [
      order.id,
    ]);
    expect(grants).toHaveLength(1);
    expect(paidEvents).toHaveLength(1);
  });

  it('accepts and drops a retired invitation setting so older designs still save', async () => {
    const admin = await api.signIn();
    // A design saved while the opening-screen option existed still carries openingStyle.
    await api.db.query(
      `UPDATE weddings SET invitation_settings = invitation_settings || '{"openingStyle":"golden"}'::jsonb`,
    );
    const saved = await admin
      .put('/api/weddings/current/invitation')
      .send({ openingStyle: 'golden', invitationHeading: 'Welcome' })
      .expect(200);
    expect(saved.body).toMatchObject({ invitationHeading: 'Welcome' });
    expect(saved.body).not.toHaveProperty('openingStyle');
    // Other unknown settings are still refused.
    await admin.put('/api/weddings/current/invitation').send({ madeUp: 'x' }).expect(400);
  });

  it('answers guest pages publicly with invitation-safe data, and 404 for unknown links', async () => {
    await request(api.app).get('/api/weddings/current/invitation').expect(401);
    const response = await request(api.app).get('/api/public/invitations/a7d4e2c9f0614b83').expect(200);
    expect(response.body).toMatchObject({
      templateId: 'split',
      settings: {},
      event: {
        time: '17:00',
        details: {
          partnerOne: 'Simeng',
          partnerTwo: 'Chanthy',
          date: '2028-01-08',
          venue: 'Battambang',
        },
        coverPhotoUrl: '/images/cover.jpg',
      },
      guest: { name: 'Kimhong & Sreypich', partySize: 1 },
    });
    expect(response.body.event).not.toHaveProperty('managers');
    expect(response.body.guest).not.toHaveProperty('email');
    expect(response.body.guest).not.toHaveProperty('phone');
    await request(api.app).get('/api/public/invitations/not-a-token').expect(404);

    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    await planner
      .put('/api/weddings/current/invitation')
      .send({ nameOne: 'Chanthy', nameTwo: 'Simeng', ceremonyTime: '09:30' })
      .expect(200);
    const updated = await request(api.app)
      .get('/api/public/invitations/a7d4e2c9f0614b83')
      .expect(200);
    expect(updated.body.settings).toEqual({
      nameOne: 'Chanthy',
      nameTwo: 'Simeng',
      ceremonyTime: '09:30',
    });
  });

  it('saves the getting-there, call, video and meal settings the editor sends', async () => {
    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    const settings = {
      contactPhone: '+855 12 345 678',
      directionsKhmer: 'ផ្លូវ',
      directionsEnglish: 'Turn left at the market.',
      travelInfoKhmer: 'សណ្ឋាគារ',
      travelInfoEnglish: 'Hotels nearby.',
      liveStreamUrl: 'https://example.com/live',
      videoUrl: 'https://example.com/video',
      sharePhotosUrl: 'https://example.com/photos',
      askMealPreference: false,
      titleFont: 'serif',
      galleryLayout: 'carousel',
    };
    await planner.put('/api/weddings/current/invitation').send(settings).expect(200);
    const guest = await request(api.app).get('/api/public/invitations/a7d4e2c9f0614b83').expect(200);
    expect(guest.body.settings).toEqual(settings);
  });

  it("lets the invitation cover follow the event's cover instead of storing a copy", async () => {
    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    // Without a cover of its own, the editor gets the event's cover, as guests do.
    expect((await planner.get('/api/weddings/current/invitation').expect(200)).body).toEqual({
      coverPhotoUrl: '/images/cover.jpg',
    });

    await planner
      .put('/api/weddings/current/invitation')
      .send({ coverPhotoUrl: '/images/custom.jpg' })
      .expect(200);
    const followed = await planner
      .put('/api/weddings/current/invitation')
      .send({ coverPhotoUrl: null, nameOne: 'Chanthy' })
      .expect(200);
    expect(followed.body).toEqual({ coverPhotoUrl: '/images/cover.jpg', nameOne: 'Chanthy' });
    // Stored without a cover, so guests see the event's cover.
    const guest = await request(api.app).get('/api/public/invitations/a7d4e2c9f0614b83').expect(200);
    expect(guest.body.settings).toEqual({ nameOne: 'Chanthy' });

    // A big photo copied into the design is refused, with a reason.
    const tooLong = await planner
      .put('/api/weddings/current/invitation')
      .send({ coverPhotoUrl: `data:image/jpeg;base64,${'A'.repeat(6000)}` })
      .expect(400);
    expect(tooLong.body.error).toBe('Invitation setting coverPhotoUrl is invalid.');
  });
});
