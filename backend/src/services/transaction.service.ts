import { randomUUID } from 'crypto';
import { z } from 'zod';
import prisma from '../lib/prisma';
import { addDays, today } from '../lib/cycle-dates';
import { BillingCycle, Transaction } from '@prisma/client';
import {
  Db,
  findOrCreateCycleForDate,
  findOrCreateNextCycle,
  withUserLock,
} from './cycle-resolver';

// ─── Schemas ──────────────────────────────────────────────────────────────────

export const MAX_INSTALLMENTS = 120;

/** Data de um lançamento: no máximo um ano à frente (protege de ano digitado errado). */
const entryDate = z
  .string()
  .date()
  .refine((value) => new Date(value) <= addDays(today(), 366), {
    message: 'Date is too far in the future',
  });

const description = z.string().trim().min(1).max(200);
const cents = z.number().int().positive().max(2_000_000_000);

const transactionFields = {
  description,
  /** Valor de cada parcela, em centavos. */
  amount: cents.optional(),
  /** Valor total da compra, dividido entre as parcelas sem perder centavos. */
  totalAmount: cents.optional(),
  // No lançamento novo também limita o passado: um ano errado criaria dezenas de ciclos
  date: entryDate.refine((value) => new Date(value) >= addDays(today(), -2 * 366), {
    message: 'Date is too far in the past',
  }),
  type: z.enum(['ESSENTIAL', 'NON_ESSENTIAL', 'INCOME']),
  paymentMethod: z.enum(['CREDIT_CARD', 'DEBIT_CARD', 'PIX', 'CASH']),
  installmentTotal: z.number().int().min(1).max(MAX_INSTALLMENTS).default(1),
};

export const createTransactionSchema = z
  .object(transactionFields)
  .refine((v) => (v.amount === undefined) !== (v.totalAmount === undefined), {
    message: 'Provide exactly one of amount or totalAmount',
    path: ['amount'],
  })
  .refine((v) => v.totalAmount === undefined || v.totalAmount >= v.installmentTotal, {
    message: 'totalAmount must be at least 1 cent per installment',
    path: ['totalAmount'],
  });

export const updateTransactionSchema = z.object({
  description: description.optional(),
  amount: cents.optional(),
  date: entryDate.optional(),
  type: z.enum(['ESSENTIAL', 'NON_ESSENTIAL', 'INCOME']).optional(),
  paymentMethod: z.enum(['CREDIT_CARD', 'DEBIT_CARD', 'PIX', 'CASH']).optional(),
});

export type CreateTransactionInput = z.infer<typeof createTransactionSchema>;
export type UpdateTransactionInput = z.infer<typeof updateTransactionSchema>;

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Divide o total em parcelas inteiras; os centavos que sobram vão nas primeiras. */
export function splitAmount(total: number, parts: number): number[] {
  const base = Math.floor(total / parts);
  const remainder = total - base * parts;
  return Array.from({ length: parts }, (_, i) => base + (i < remainder ? 1 : 0));
}

async function createInstallments(
  db: Db,
  userId: string,
  baseCycle: BillingCycle,
  input: CreateTransactionInput,
) {
  const { installmentTotal, description, amount, totalAmount, date, type, paymentMethod } = input;
  const isInstallment = installmentTotal > 1;
  const amounts =
    totalAmount !== undefined
      ? splitAmount(totalAmount, installmentTotal)
      : Array<number>(installmentTotal).fill(amount!);

  const created: Transaction[] = [];
  const installmentGroupId = isInstallment ? randomUUID() : null;
  let currentCycle = baseCycle;

  for (let i = 1; i <= installmentTotal; i++) {
    const desc = isInstallment ? `${description} ${i}/${installmentTotal}` : description;

    const tx = await db.transaction.create({
      data: {
        userId,
        billingCycleId: currentCycle.id,
        description: desc,
        amount: amounts[i - 1],
        date: new Date(date),
        type,
        paymentMethod,
        installmentIndex: isInstallment ? i : null,
        installmentTotal: isInstallment ? installmentTotal : null,
        installmentGroupId,
      },
    });

    created.push(tx);

    if (i < installmentTotal) {
      currentCycle = await findOrCreateNextCycle(db, userId, currentCycle);
    }
  }

  return created;
}

// ─── Service functions ────────────────────────────────────────────────────────

export async function getTransactions(userId: string, cycleId: string) {
  const cycle = await prisma.billingCycle.findFirst({ where: { id: cycleId, userId } });
  if (!cycle) return null;

  return prisma.transaction.findMany({
    where: { billingCycleId: cycleId, userId },
    orderBy: { date: 'desc' },
  });
}

/** Lança no ciclo informado. Retorna `null` se o ciclo não for do usuário. */
export async function createTransaction(
  userId: string,
  cycleId: string,
  input: CreateTransactionInput,
) {
  return withUserLock(userId, async (db) => {
    const cycle = await db.billingCycle.findFirst({ where: { id: cycleId, userId } });
    if (!cycle) return null;
    return createInstallments(db, userId, cycle, input);
  });
}

/**
 * Lança no ciclo que contém a data do lançamento.
 * Retorna `null` se o usuário ainda não tem nenhum ciclo.
 */
export async function createTransactionByDate(userId: string, input: CreateTransactionInput) {
  return withUserLock(userId, async (db) => {
    const cycle = await findOrCreateCycleForDate(db, userId, new Date(input.date));
    if (!cycle) return null;
    return createInstallments(db, userId, cycle, input);
  });
}

export async function updateTransaction(
  userId: string,
  transactionId: string,
  input: UpdateTransactionInput,
) {
  return withUserLock(userId, async (db) => {
    const existing = await db.transaction.findFirst({
      where: { id: transactionId, userId },
    });
    if (!existing) return null;

    // Mudou a data de um lançamento à vista: ele vai para o ciclo da nova data.
    // Parcelas ficam onde estão, pois a data delas é a da compra original.
    const newDate = input.date !== undefined ? new Date(input.date) : undefined;
    const movesCycle =
      newDate !== undefined &&
      existing.installmentTotal === null &&
      newDate.getTime() !== existing.date.getTime();
    const cycle = movesCycle ? await findOrCreateCycleForDate(db, userId, newDate) : null;

    return db.transaction.update({
      where: { id: transactionId },
      data: {
        ...(input.description !== undefined && { description: input.description }),
        ...(input.amount !== undefined && { amount: input.amount }),
        ...(newDate !== undefined && { date: newDate }),
        ...(cycle && { billingCycleId: cycle.id }),
        ...(input.type !== undefined && { type: input.type }),
        ...(input.paymentMethod !== undefined && { paymentMethod: input.paymentMethod }),
      },
    });
  });
}

export const DELETE_SCOPES = ['single', 'following', 'all'] as const;
export type DeleteScope = (typeof DELETE_SCOPES)[number];

/**
 * Exclui um lançamento. Em parcelas, `following` exclui esta e as próximas,
 * e `all` exclui a compra inteira.
 *
 * Retorna `'NOT_GROUPED'` para parcelas antigas, sem vínculo entre si.
 */
export async function deleteTransaction(
  userId: string,
  transactionId: string,
  scope: DeleteScope = 'single',
) {
  const existing = await prisma.transaction.findFirst({
    where: { id: transactionId, userId },
  });
  if (!existing) return null;

  if (scope === 'single' || existing.installmentTotal === null) {
    await prisma.transaction.delete({ where: { id: transactionId } });
    return true;
  }

  if (!existing.installmentGroupId) return 'NOT_GROUPED';

  await prisma.transaction.deleteMany({
    where: {
      userId,
      installmentGroupId: existing.installmentGroupId,
      ...(scope === 'following' && { installmentIndex: { gte: existing.installmentIndex! } }),
    },
  });
  return true;
}
