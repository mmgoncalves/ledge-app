// ─── Mock Prisma ──────────────────────────────────────────────────────────────

jest.mock('../../src/lib/prisma', () => {
  const client = {
    $executeRaw: jest.fn(),
    $transaction: jest.fn(),
    billingCycle: {
      findFirst: jest.fn(),
      create: jest.fn(),
    },
    transaction: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn(),
    },
  };
  client.$transaction.mockImplementation((work: (db: unknown) => unknown) => work(client));
  return { __esModule: true, default: client };
});

import prisma from '../../src/lib/prisma';

const mockPrisma = prisma as jest.Mocked<typeof prisma> & {
  billingCycle: jest.Mocked<typeof prisma.billingCycle>;
  transaction: jest.Mocked<typeof prisma.transaction>;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────

const userId = 'user-uuid-1';

function makeCycle(overrides: Partial<{
  id: string;
  startDate: Date;
  endDate: Date;
  cutDay: number;
}> = {}) {
  return {
    id: overrides.id ?? 'cycle-uuid-1',
    userId,
    startDate: overrides.startDate ?? new Date('2026-05-01'),
    endDate: overrides.endDate ?? new Date('2026-05-31'),
    cutDay: overrides.cutDay ?? 10,
    createdAt: new Date('2026-05-01'),
  };
}

// ─── installment description format ──────────────────────────────────────────

import {
  createTransaction,
  getTransactions,
  updateTransaction,
  deleteTransaction,
} from '../../src/services/transaction.service';

const baseCycle = makeCycle();

const baseInput = {
  description: 'Notebook',
  amount: 300000,
  date: '2026-05-10',
  type: 'NON_ESSENTIAL' as const,
  paymentMethod: 'CREDIT_CARD' as const,
  installmentTotal: 1,
};

describe('createTransaction — installments', () => {
  beforeEach(() => jest.clearAllMocks());

  it('creates a single transaction without installment fields when installmentTotal = 1', async () => {
    // given
    (mockPrisma.billingCycle.findFirst as jest.Mock).mockResolvedValue(baseCycle);
    (mockPrisma.transaction.create as jest.Mock).mockResolvedValue({ id: 'tx-1' });

    // when
    await createTransaction(userId, baseCycle.id, { ...baseInput, installmentTotal: 1 });

    // then
    const call = (mockPrisma.transaction.create as jest.Mock).mock.calls[0][0];
    expect(call.data.installmentIndex).toBeNull();
    expect(call.data.installmentTotal).toBeNull();
    expect(call.data.description).toBe('Notebook');
    expect(mockPrisma.transaction.create).toHaveBeenCalledTimes(1);
  });

  it('creates 3 transactions with formatted descriptions for installmentTotal = 3', async () => {
    // given
    const cycle1 = makeCycle({ id: 'cycle-1' });
    const cycle2 = makeCycle({
      id: 'cycle-2',
      startDate: new Date('2026-06-01'),
      endDate: new Date('2026-06-10'),
    });
    const cycle3 = makeCycle({
      id: 'cycle-3',
      startDate: new Date('2026-06-11'),
      endDate: new Date('2026-07-10'),
    });

    (mockPrisma.billingCycle.findFirst as jest.Mock)
      .mockResolvedValueOnce(cycle1)   // base cycle lookup
      .mockResolvedValueOnce(cycle2)   // findOrCreateNextCycle for installment 2
      .mockResolvedValueOnce(cycle3);  // findOrCreateNextCycle for installment 3

    (mockPrisma.transaction.create as jest.Mock)
      .mockResolvedValueOnce({ id: 'tx-1', description: 'Notebook 1/3' })
      .mockResolvedValueOnce({ id: 'tx-2', description: 'Notebook 2/3' })
      .mockResolvedValueOnce({ id: 'tx-3', description: 'Notebook 3/3' });

    // when
    const result = await createTransaction(userId, cycle1.id, {
      ...baseInput,
      installmentTotal: 3,
    });

    // then
    expect(result).toHaveLength(3);
    expect(mockPrisma.transaction.create).toHaveBeenCalledTimes(3);

    const calls = (mockPrisma.transaction.create as jest.Mock).mock.calls;
    expect(calls[0][0].data.description).toBe('Notebook 1/3');
    expect(calls[1][0].data.description).toBe('Notebook 2/3');
    expect(calls[2][0].data.description).toBe('Notebook 3/3');
  });

  it('each installment goes to a separate cycle', async () => {
    // given
    const cycle1 = makeCycle({ id: 'cycle-1' });
    const cycle2 = makeCycle({
      id: 'cycle-2',
      startDate: new Date('2026-06-01'),
      endDate: new Date('2026-06-10'),
    });
    const cycle3 = makeCycle({
      id: 'cycle-3',
      startDate: new Date('2026-06-11'),
      endDate: new Date('2026-07-10'),
    });

    (mockPrisma.billingCycle.findFirst as jest.Mock)
      .mockResolvedValueOnce(cycle1)
      .mockResolvedValueOnce(cycle2)
      .mockResolvedValueOnce(cycle3);

    (mockPrisma.transaction.create as jest.Mock).mockResolvedValue({ id: 'tx' });

    // when
    await createTransaction(userId, cycle1.id, { ...baseInput, installmentTotal: 3 });

    // then
    const calls = (mockPrisma.transaction.create as jest.Mock).mock.calls;
    expect(calls[0][0].data.billingCycleId).toBe('cycle-1');
    expect(calls[1][0].data.billingCycleId).toBe('cycle-2');
    expect(calls[2][0].data.billingCycleId).toBe('cycle-3');
  });

  it('returns null when the base cycle does not belong to the user', async () => {
    // given
    (mockPrisma.billingCycle.findFirst as jest.Mock).mockResolvedValue(null);

    // when
    const result = await createTransaction(userId, 'nonexistent-cycle', baseInput);

    // then
    expect(result).toBeNull();
    expect(mockPrisma.transaction.create).not.toHaveBeenCalled();
  });
});

describe('getTransactions', () => {
  beforeEach(() => jest.clearAllMocks());

  it('returns transactions for a valid cycle', async () => {
    // given
    (mockPrisma.billingCycle.findFirst as jest.Mock).mockResolvedValue(baseCycle);
    (mockPrisma.transaction.findMany as jest.Mock).mockResolvedValue([{ id: 'tx-1' }]);

    // when
    const result = await getTransactions(userId, baseCycle.id);

    // then
    expect(result).toHaveLength(1);
  });

  it('returns null when cycle does not belong to user', async () => {
    // given
    (mockPrisma.billingCycle.findFirst as jest.Mock).mockResolvedValue(null);

    // when
    const result = await getTransactions(userId, 'nonexistent');

    // then
    expect(result).toBeNull();
    expect(mockPrisma.transaction.findMany).not.toHaveBeenCalled();
  });
});

describe('updateTransaction', () => {
  beforeEach(() => jest.clearAllMocks());

  it('updates only the provided fields', async () => {
    // given
    const existing = { id: 'tx-1', userId, description: 'Old', amount: 100, installmentTotal: null };
    (mockPrisma.transaction.findFirst as jest.Mock).mockResolvedValue(existing);
    (mockPrisma.transaction.update as jest.Mock).mockResolvedValue({ ...existing, description: 'New' });

    // when
    const result = await updateTransaction(userId, 'tx-1', { description: 'New' });

    // then
    expect(result).not.toBeNull();
    const updateCall = (mockPrisma.transaction.update as jest.Mock).mock.calls[0][0];
    expect(updateCall.data).toEqual({ description: 'New' });
  });

  it('returns null when transaction does not belong to user', async () => {
    // given
    (mockPrisma.transaction.findFirst as jest.Mock).mockResolvedValue(null);

    // when
    const result = await updateTransaction(userId, 'nonexistent', { description: 'X' });

    // then
    expect(result).toBeNull();
    expect(mockPrisma.transaction.update).not.toHaveBeenCalled();
  });
});

describe('deleteTransaction', () => {
  beforeEach(() => jest.clearAllMocks());

  it('deletes only the specified transaction', async () => {
    // given
    (mockPrisma.transaction.findFirst as jest.Mock).mockResolvedValue({ id: 'tx-1', userId });
    (mockPrisma.transaction.delete as jest.Mock).mockResolvedValue({});

    // when
    const result = await deleteTransaction(userId, 'tx-1');

    // then
    expect(result).toBe(true);
    expect(mockPrisma.transaction.delete).toHaveBeenCalledWith({ where: { id: 'tx-1' } });
    expect(mockPrisma.transaction.delete).toHaveBeenCalledTimes(1);
  });

  it('returns null when transaction does not belong to user', async () => {
    // given
    (mockPrisma.transaction.findFirst as jest.Mock).mockResolvedValue(null);

    // when
    const result = await deleteTransaction(userId, 'nonexistent');

    // then
    expect(result).toBeNull();
    expect(mockPrisma.transaction.delete).not.toHaveBeenCalled();
  });
});
