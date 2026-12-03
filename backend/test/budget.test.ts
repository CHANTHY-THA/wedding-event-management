import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestApi } from './helpers.js';

describe('wedding budget API', () => {
  let api: Awaited<ReturnType<typeof createTestApi>>;

  beforeEach(async () => {
    api = await createTestApi();
  });

  afterEach(() => api.db.close());

  it('persists the total and expense create, update, and delete operations', async () => {
    const agent = await api.signIn();
    expect((await agent.get('/api/budget').expect(200)).body).toEqual({
      total: 0,
      expenses: [],
    });

    await agent.put('/api/budget').send({ total: 25000 }).expect(200, { total: 25000 });

    const details = {
      name: 'Reception hall',
      vendorId: 3,
      vendorName: 'Lotus Hotel',
      category: 'Venue & catering',
      estimated: 12000,
      paid: 2500,
      dueDate: '2026-10-25',
      notes: 'Deposit paid.',
    };
    const created = (await agent.post('/api/budget/expenses').send(details).expect(201)).body;
    expect(created).toMatchObject({ ...details, id: expect.any(Number) });

    const updated = (
      await agent
        .put(`/api/budget/expenses/${created.id}`)
        .send({ ...details, paid: 12000, dueDate: '' })
        .expect(200)
    ).body;
    expect(updated).toMatchObject({ id: created.id, paid: 12000, dueDate: '' });
    expect((await agent.get('/api/budget').expect(200)).body).toEqual({
      total: 25000,
      expenses: [updated],
    });

    await agent.delete(`/api/budget/expenses/${created.id}`).send({}).expect(204);
    await agent.delete(`/api/budget/expenses/${created.id}`).send({}).expect(404);
    expect((await agent.get('/api/budget').expect(200)).body.expenses).toEqual([]);
  });

  it('validates input and keeps budget items scoped to the signed-in wedding', async () => {
    const agent = await api.signIn();
    const details = {
      name: 'Reception hall',
      vendorId: null,
      category: 'Venue & catering',
      estimated: 12000,
      paid: 0,
      dueDate: '',
      notes: '',
    };

    await agent.put('/api/budget').send({ total: -1 }).expect(400);
    await agent.post('/api/budget/expenses').send({ ...details, dueDate: '2026-02-31' }).expect(400);
    await agent.post('/api/budget/expenses').send({ ...details, estimated: 0 }).expect(400);

    const [otherWedding] = await api.db.query<{ id: number }>(
      'INSERT INTO weddings (name) VALUES ($1) RETURNING id',
      ['Other wedding'],
    );
    const [otherExpense] = await api.db.query<{ id: number }>(
      `INSERT INTO budget_expenses (wedding_id, name, category, estimated)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [otherWedding.id, 'Other venue', 'Other', 100],
    );
    await agent
      .put(`/api/budget/expenses/${otherExpense.id}`)
      .send(details)
      .expect(404);
    expect((await agent.get('/api/budget').expect(200)).body.expenses).toEqual([]);
  });

  it('allows planners but denies helpers and unauthenticated users', async () => {
    await request(api.app).get('/api/budget').expect(401);
    const helper = await api.signIn('helper@vows.local', 'vows-helper');
    await helper.get('/api/budget').expect(403);

    const planner = await api.signIn('planner@vows.local', 'vows-planner');
    expect((await planner.get('/api/budget').expect(200)).body.expenses).toEqual([]);
  });
});
