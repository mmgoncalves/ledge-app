import prisma from '../lib/prisma';
import { z } from 'zod';
import { addDays, periodAfter, periodContaining, today } from '../lib/cycle-dates';
import { findOrCreateCycleForDate, withUserLock } from './cycle-resolver';

export const createCycleSchema = z
  .object({
    startDate: z.string().date().optional(),
    endDate: z.string().date().optional(),
    cutDay: z.number().int().min(1).max(31),
  })
  .refine((v) => (v.startDate === undefined) === (v.endDate === undefined), {
    message: 'Provide both startDate and endDate, or neither',
    path: ['endDate'],
  })
  .refine((v) => !v.startDate || !v.endDate || v.startDate <= v.endDate, {
    message: 'endDate must not be before startDate',
    path: ['endDate'],
  });

export type CreateCycleInput = z.infer<typeof createCycleSchema>;

export async function getCycles(userId: string) {
  return prisma.billingCycle.findMany({
    where: { userId },
    orderBy: { startDate: 'desc' },
  });
}

/**
 * Ciclo de hoje. Se o usuário já tem ciclos mas nenhum cobre hoje,
 * os que faltam são criados. Retorna `null` só para quem nunca criou um.
 */
export async function getCurrentCycle(userId: string) {
  return withUserLock(userId, async (db) => {
    const cycle = await findOrCreateCycleForDate(db, userId, today());
    if (!cycle) return null;

    return db.billingCycle.findFirst({
      where: { id: cycle.id, userId },
      include: { transactions: { orderBy: { date: 'desc' } } },
    });
  });
}

export async function getCycleById(userId: string, cycleId: string) {
  const cycle = await prisma.billingCycle.findFirst({
    where: { id: cycleId, userId },
    include: { transactions: { orderBy: { date: 'desc' } } },
  });

  return cycle;
}

/**
 * Cria um ciclo. Só com `cutDay`, o período é o que contém hoje.
 * Retorna `null` se o período se sobrepõe a um ciclo existente.
 */
export async function createCycle(userId: string, input: CreateCycleInput) {
  const period =
    input.startDate && input.endDate
      ? { startDate: new Date(input.startDate), endDate: new Date(input.endDate) }
      : periodContaining(today(), input.cutDay);

  return withUserLock(userId, async (db) => {
    const overlapping = await db.billingCycle.findFirst({
      where: {
        userId,
        startDate: { lte: period.endDate },
        endDate: { gte: period.startDate },
      },
    });
    if (overlapping) return null;

    return db.billingCycle.create({ data: { userId, ...period, cutDay: input.cutDay } });
  });
}

/**
 * Muda o dia de fechamento a partir do ciclo atual. Os ciclos passados ficam
 * como estão; o atual e os futuros mudam de período mantendo seus lançamentos.
 *
 * Retorna `null` se o usuário ainda não tem ciclo.
 */
export async function changeCutDay(userId: string, cutDay: number) {
  return withUserLock(userId, async (db) => {
    const current = await findOrCreateCycleForDate(db, userId, today());
    if (!current) return null;

    let endDate = periodAfter(addDays(current.startDate, -1), cutDay).endDate;
    // O ciclo atual precisa continuar contendo hoje
    while (endDate < today()) endDate = periodAfter(endDate, cutDay).endDate;

    const updated = await db.billingCycle.update({
      where: { id: current.id },
      data: { endDate, cutDay },
    });

    const later = await db.billingCycle.findMany({
      where: { userId, startDate: { gt: current.startDate } },
      orderBy: { startDate: 'asc' },
    });
    let previousEnd = endDate;
    for (const cycle of later) {
      const period = periodAfter(previousEnd, cutDay);
      await db.billingCycle.update({ where: { id: cycle.id }, data: { ...period, cutDay } });
      previousEnd = period.endDate;
    }

    return updated;
  });
}

export const changeCutDaySchema = z.object({ cutDay: z.number().int().min(1).max(31) });

export interface CycleSummary {
  totalIncome: number;
  totalEssential: number;
  totalNonEssential: number;
  balance: number;
  transactionCount: number;
}

export interface CycleHistoryEntry extends CycleSummary {
  id: string;
  startDate: Date;
  endDate: Date;
  isCurrent: boolean;
}

/**
 * Totais por ciclo: os `past` últimos até o atual e os `future` seguintes
 * (parcelas já lançadas). Em ordem cronológica.
 */
export async function getCycleHistory(
  userId: string,
  past: number,
  future: number,
): Promise<CycleHistoryEntry[]> {
  const now = today();
  const [started, upcoming] = await Promise.all([
    prisma.billingCycle.findMany({
      where: { userId, startDate: { lte: now } },
      orderBy: { startDate: 'desc' },
      take: past,
    }),
    prisma.billingCycle.findMany({
      where: { userId, startDate: { gt: now } },
      orderBy: { startDate: 'asc' },
      take: future,
    }),
  ]);
  const cycles = [...started.reverse(), ...upcoming];

  const grouped = await prisma.transaction.groupBy({
    by: ['billingCycleId', 'type'],
    where: { userId, billingCycleId: { in: cycles.map((c) => c.id) } },
    _sum: { amount: true },
    _count: { id: true },
  });

  return cycles.map((cycle) => ({
    id: cycle.id,
    startDate: cycle.startDate,
    endDate: cycle.endDate,
    isCurrent: cycle.startDate <= now && cycle.endDate >= now,
    ...summarize(grouped.filter((row) => row.billingCycleId === cycle.id)),
  }));
}

export interface CycleNeighbors {
  previous: Awaited<ReturnType<typeof prisma.billingCycle.findFirst>>;
  next: Awaited<ReturnType<typeof prisma.billingCycle.findFirst>>;
}

export async function getCycleNeighbors(
  userId: string,
  cycleId: string,
): Promise<CycleNeighbors | null> {
  const cycle = await prisma.billingCycle.findFirst({ where: { id: cycleId, userId } });
  if (!cycle) return null;

  const [previous, next] = await Promise.all([
    prisma.billingCycle.findFirst({
      where: { userId, startDate: { lt: cycle.startDate } },
      orderBy: { startDate: 'desc' },
    }),
    prisma.billingCycle.findFirst({
      where: { userId, startDate: { gt: cycle.startDate } },
      orderBy: { startDate: 'asc' },
    }),
  ]);

  return { previous, next };
}

export async function getCycleSummary(
  userId: string,
  cycleId: string,
): Promise<CycleSummary | null> {
  const cycle = await prisma.billingCycle.findFirst({ where: { id: cycleId, userId } });
  if (!cycle) return null;

  const grouped = await prisma.transaction.groupBy({
    by: ['type'],
    where: { billingCycleId: cycleId, userId },
    _sum: { amount: true },
    _count: { id: true },
  });

  return summarize(grouped);
}

function summarize(
  rows: { type: string; _sum: { amount: number | null }; _count: { id: number } }[],
): CycleSummary {
  let totalIncome = 0;
  let totalEssential = 0;
  let totalNonEssential = 0;
  let transactionCount = 0;

  for (const row of rows) {
    const sum = row._sum.amount ?? 0;
    const count = row._count.id ?? 0;
    transactionCount += count;

    if (row.type === 'INCOME') totalIncome = sum;
    else if (row.type === 'ESSENTIAL') totalEssential = sum;
    else if (row.type === 'NON_ESSENTIAL') totalNonEssential = sum;
  }

  return {
    totalIncome,
    totalEssential,
    totalNonEssential,
    balance: totalIncome - totalEssential - totalNonEssential,
    transactionCount,
  };
}
