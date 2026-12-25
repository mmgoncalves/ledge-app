import { BillingCycle, Prisma } from '@prisma/client';
import prisma from '../lib/prisma';
import { periodAfter, periodBefore } from '../lib/cycle-dates';

/** Limite de ciclos criados de uma vez (10 anos de faturas mensais). */
const MAX_GENERATED_CYCLES = 120;

export class CycleRangeError extends Error {
  constructor() {
    super('Date is too far from the existing billing cycles');
    this.name = 'CycleRangeError';
  }
}

export type Db = Prisma.TransactionClient;

/**
 * Executa `work` numa transação com lock por usuário, para que requisições
 * concorrentes não criem ciclos duplicados.
 */
export function withUserLock<T>(userId: string, work: (db: Db) => Promise<T>): Promise<T> {
  return prisma.$transaction(
    async (db) => {
      await db.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${userId}))`;
      return work(db);
    },
    { timeout: 20_000 },
  );
}

/** Ciclo seguinte ao informado, criando-o se ainda não existir. */
export async function findOrCreateNextCycle(
  db: Db,
  userId: string,
  current: Pick<BillingCycle, 'endDate' | 'cutDay'>,
): Promise<BillingCycle> {
  const period = periodAfter(current.endDate, current.cutDay);

  const existing = await db.billingCycle.findFirst({
    where: { userId, startDate: { gt: current.endDate } },
    orderBy: { startDate: 'asc' },
  });
  // Só reaproveita se for de fato o próximo; um ciclo distante deixaria um buraco.
  if (existing && existing.startDate <= period.endDate) return existing;

  return db.billingCycle.create({
    data: { userId, ...period, cutDay: current.cutDay },
  });
}

/**
 * Ciclo que contém `date`, gerando os ciclos que faltam a partir dos
 * existentes. Retorna `null` se o usuário ainda não tem nenhum ciclo.
 */
export async function findOrCreateCycleForDate(
  db: Db,
  userId: string,
  date: Date,
): Promise<BillingCycle | null> {
  const containing = await db.billingCycle.findFirst({
    where: { userId, startDate: { lte: date }, endDate: { gte: date } },
    orderBy: { startDate: 'desc' },
  });
  if (containing) return containing;

  const earlier = await db.billingCycle.findFirst({
    where: { userId, endDate: { lt: date } },
    orderBy: { endDate: 'desc' },
  });

  if (earlier) {
    let cycle = earlier;
    for (let i = 0; i < MAX_GENERATED_CYCLES; i++) {
      cycle = await findOrCreateNextCycle(db, userId, cycle);
      if (cycle.endDate >= date) return cycle;
    }
    throw new CycleRangeError();
  }

  let cycle = await db.billingCycle.findFirst({
    where: { userId },
    orderBy: { startDate: 'asc' },
  });
  if (!cycle) return null;

  for (let i = 0; i < MAX_GENERATED_CYCLES; i++) {
    const period = periodBefore(cycle.startDate, cycle.cutDay);
    cycle = await db.billingCycle.create({
      data: { userId, ...period, cutDay: cycle.cutDay },
    });
    if (cycle.startDate <= date) return cycle;
  }
  throw new CycleRangeError();
}
