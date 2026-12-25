import request from 'supertest';
import app from '../../src/app';
import prisma from '../../src/lib/prisma';
import { addDays, today } from '../../src/lib/cycle-dates';
import { splitAmount } from '../../src/services/transaction.service';

// Fluxo de ponta a ponta contra o PostgreSQL (o mesmo do CI).

const email = `flow-${Date.now()}-${process.pid}@test.local`;
let auth: string;
let userId: string;

const iso = (date: Date) => date.toISOString().slice(0, 10);

const purchase = {
  description: 'Sofá',
  totalAmount: 10000,
  date: iso(today()),
  type: 'ESSENTIAL',
  paymentMethod: 'CREDIT_CARD',
  installmentTotal: 3,
};

beforeAll(async () => {
  const user = await request(app).post('/auth/register').send({ email, password: 'secret123' });
  userId = user.body.id;
  const login = await request(app).post('/auth/login').send({ email, password: 'secret123' });
  auth = `Bearer ${login.body.token}`;
});

afterAll(async () => {
  await prisma.user.delete({ where: { id: userId } });
  await prisma.$disconnect();
});

const get = (url: string) => request(app).get(url).set('Authorization', auth);
const post = (url: string, body: object) =>
  request(app).post(url).set('Authorization', auth).send(body);

describe('billing cycle flow', () => {
  it('has no current cycle and refuses entries before onboarding', async () => {
    expect((await get('/cycles/current')).status).toBe(404);
    expect((await post('/transactions', purchase)).status).toBe(404);
  });

  it('creates the first cycle from the cut day only', async () => {
    const res = await post('/cycles', { cutDay: 4 });
    expect(res.status).toBe(201);
    expect((await get('/cycles/current')).body.id).toBe(res.body.id);
  });

  it('rejects an overlapping cycle', async () => {
    expect((await post('/cycles', { cutDay: 10 })).status).toBe(409);
  });

  it('splits installments across contiguous cycles without losing cents', async () => {
    const res = await post('/transactions', purchase);
    expect(res.status).toBe(201);
    expect(res.body.map((t: { amount: number }) => t.amount)).toEqual([3334, 3333, 3333]);

    const cycles = (await get('/cycles')).body.reverse();
    expect(cycles).toHaveLength(3);
    expect(new Date(cycles[1].startDate)).toEqual(addDays(new Date(cycles[0].endDate), 1));
    expect(cycles.map((c: { endDate: string }) => new Date(c.endDate).getUTCDate())).toEqual([
      4, 4, 4,
    ]);
  });

  it('creates past cycles for a backdated entry', async () => {
    const res = await post('/transactions', {
      ...purchase,
      installmentTotal: 1,
      date: iso(addDays(today(), -70)),
    });
    expect(res.status).toBe(201);
    expect((await get('/cycles')).body.length).toBeGreaterThanOrEqual(5);
  });

  it('moves a single entry to the cycle of its new date', async () => {
    const current = (await get('/cycles/current')).body;
    const created = await post('/transactions', {
      ...purchase,
      totalAmount: 500,
      installmentTotal: 1,
    });
    expect(created.body[0].billingCycleId).toBe(current.id);

    const res = await request(app)
      .put(`/transactions/${created.body[0].id}`)
      .set('Authorization', auth)
      .send({ date: iso(addDays(new Date(current.startDate), -1)) });
    expect(res.status).toBe(200);
    expect(res.body.billingCycleId).not.toBe(current.id);
  });

  it('deletes this and the following installments, or the whole purchase', async () => {
    const created = await post('/transactions', { ...purchase, installmentTotal: 4 });
    const ids = created.body.map((t: { id: string }) => t.id);
    const remaining = () => prisma.transaction.count({ where: { userId, id: { in: ids } } });
    const del = (id: string, scope: string) =>
      request(app).delete(`/transactions/${id}?scope=${scope}`).set('Authorization', auth);

    expect((await del(ids[0], 'everything')).status).toBe(400);
    expect((await del(ids[2], 'following')).status).toBe(204);
    expect(await remaining()).toBe(2);
    expect((await del(ids[1], 'all')).status).toBe(204);
    expect(await remaining()).toBe(0);
  });

  it('summarizes past, current and future cycles in order', async () => {
    const res = await get('/cycles/history?past=2&future=1');
    expect(res.status).toBe(200);
    expect(res.body).toHaveLength(3);
    expect(res.body.map((c: { isCurrent: boolean }) => c.isCurrent)).toEqual([false, true, false]);
    const current = (await get('/cycles/current')).body;
    const summary = (await get(`/cycles/${current.id}/summary`)).body;
    expect(res.body[1]).toMatchObject(summary);
    expect((await get('/cycles/history?past=0')).status).toBe(400);
  });

  it('changes the closing day from the current cycle on, keeping entries', async () => {
    const before = (await get('/cycles')).body.reverse();
    const current = (await get('/cycles/current')).body;
    const index = before.findIndex((c: { id: string }) => c.id === current.id);

    const res = await request(app)
      .put('/cycles/cut-day')
      .set('Authorization', auth)
      .send({ cutDay: 20 });
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(current.id);

    const after = (await get('/cycles')).body.reverse();
    expect(after.slice(0, index)).toEqual(before.slice(0, index));
    for (let i = index; i < after.length; i++) {
      expect(new Date(after[i].endDate).getUTCDate()).toBe(20);
      if (i > index) {
        expect(new Date(after[i].startDate)).toEqual(addDays(new Date(after[i - 1].endDate), 1));
      }
    }
    expect((await get('/cycles/current')).body.id).toBe(current.id);
  });

  it('rejects dates far in the future and oversized updates', async () => {
    const far = iso(addDays(today(), 500));
    const res = await post('/transactions', { ...purchase, installmentTotal: 1, date: far });
    expect(res.status).toBe(400);
    const update = await request(app)
      .put('/transactions/any')
      .set('Authorization', auth)
      .send({ amount: 9999999999 });
    expect(update.status).toBe(400);
  });

  it('returns 400 for a date absurdly far away', async () => {
    const res = await post('/transactions', {
      ...purchase,
      installmentTotal: 1,
      date: '1900-01-01',
    });
    expect(res.status).toBe(400);
  });

  it('does not create duplicate cycles under concurrent requests', async () => {
    const before = (await get('/cycles')).body.length;
    const date = iso(addDays(today(), 200));
    await Promise.all(
      [1, 2, 3, 4].map(() => post('/transactions', { ...purchase, installmentTotal: 1, date })),
    );
    const cycles = (await get('/cycles')).body;
    const starts = cycles.map((c: { startDate: string }) => c.startDate);
    expect(new Set(starts).size).toBe(starts.length);
    expect(cycles.length).toBeGreaterThan(before);
  });
});

describe('splitAmount', () => {
  it('always adds up to the total', () => {
    for (const [total, parts] of [
      [100, 3],
      [999999, 24],
      [5, 5],
    ]) {
      expect(splitAmount(total, parts).reduce((a, b) => a + b, 0)).toBe(total);
    }
  });
});
