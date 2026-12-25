import request from 'supertest';
import app from '../../src/app';
import prisma from '../../src/lib/prisma';
import { parseRows } from '../../src/services/import.service';

const sheet = [
  'Data;Descrição;Valor;Tipo;Forma de pagamento',
  '10/03/2026;Aluguel;R$ 1.500,00;Essencial;Pix',
  '12/03/2026;"Jantar; com amigos";89,9;Não essencial;Crédito',
  '12/03/2026;Café;5;Não essencial;Dinheiro',
  '12/03/2026;Café;5;Não essencial;Dinheiro',
].join('\n');

describe('parseRows', () => {
  it('reads a Brazilian spreadsheet', () => {
    const { rows, errors } = parseRows(sheet);
    expect(errors).toEqual([]);
    expect(rows.map((r) => r.amount)).toEqual([150000, 8990, 500, 500]);
    expect(rows[1].description).toBe('Jantar; com amigos');
  });

  it('reports the line of each invalid row', () => {
    const { errors } = parseRows(
      'date,description,amount,type,payment_method\n2026-02-31,x,1,INCOME,PIX\n2026-02-01,x,1.5,INCOME,PIX',
    );
    expect(errors).toEqual([
      { line: 2, message: 'Invalid date' },
      { line: 3, message: 'Invalid amount' },
    ]);
  });

  it('requires the columns', () => {
    expect(parseRows('a,b\n1,2').errors).toHaveLength(1);
  });
});

describe('POST /import', () => {
  const email = `import-${Date.now()}-${process.pid}@test.local`;
  let auth: string;
  let userId: string;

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

  const upload = (body: string, query = '') =>
    request(app)
      .post(`/import${query}`)
      .set('Authorization', auth)
      .set('Content-Type', 'text/csv')
      .send(body);

  it('needs a first cycle, supports dry run and does not duplicate', async () => {
    expect((await upload(sheet)).status).toBe(409);
    await request(app).post('/cycles').set('Authorization', auth).send({ cutDay: 4 });

    expect((await upload(sheet, '?dryRun=true')).body).toMatchObject({ imported: 4 });
    expect(await prisma.transaction.count({ where: { userId } })).toBe(0);

    expect((await upload(sheet)).body).toMatchObject({ imported: 4, skipped: 0 });
    expect((await upload(sheet)).body).toMatchObject({ imported: 0, skipped: 4 });
  });

  it('restores a Ledge export keeping each installment in its cycle', async () => {
    await request(app).post('/transactions').set('Authorization', auth).send({
      description: 'TV',
      totalAmount: 3000,
      date: '2026-04-10',
      type: 'ESSENTIAL',
      paymentMethod: 'CREDIT_CARD',
      installmentTotal: 3,
    });
    const cyclesOf = async () =>
      (
        await prisma.transaction.findMany({
          where: { userId, description: { startsWith: 'TV' } },
          orderBy: { installmentIndex: 'asc' },
        })
      ).map((t) => t.billingCycleId);
    const before = await cyclesOf();

    const exported = await request(app).get('/export?format=csv').set('Authorization', auth);
    await prisma.transaction.deleteMany({ where: { userId } });

    expect((await upload(exported.text)).body).toMatchObject({ imported: 7 });
    expect(await cyclesOf()).toEqual(before);
  });

  it('keeps one installment per cycle and links them again, even near the cut', async () => {
    await prisma.transaction.deleteMany({ where: { userId } });
    await prisma.billingCycle.deleteMany({ where: { userId } });
    await request(app).post('/cycles').set('Authorization', auth).send({ cutDay: 29 });

    const rows = [1, 2, 3]
      .map((i) => `2026-01-30,Fogão ${i}/3,1000,ESSENTIAL,cartão,${i},3`)
      .join('\n');
    const csv = `date,description,amount,type,payment_method,installment_index,installment_total\n${rows}`;

    expect((await upload(csv, '?dryRun=1')).status).toBe(400);
    expect((await upload(csv)).body).toMatchObject({ imported: 3 });

    const saved = await prisma.transaction.findMany({ where: { userId } });
    expect(new Set(saved.map((t) => t.billingCycleId)).size).toBe(3);
    expect(new Set(saved.map((t) => t.installmentGroupId)).size).toBe(1);
    expect(saved[0].installmentGroupId).not.toBeNull();
  });
});
