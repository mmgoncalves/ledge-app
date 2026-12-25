import { randomUUID } from 'crypto';
import { BillingCycle, PaymentMethod, TransactionType } from '@prisma/client';
import { addDays, today } from '../lib/cycle-dates';
import { MAX_INSTALLMENTS } from './transaction.service';
import { findOrCreateCycleForDate, findOrCreateNextCycle, withUserLock } from './cycle-resolver';

export const MAX_IMPORT_ROWS = 5000;

export interface ImportRow {
  description: string;
  amount: number;
  date: string;
  type: TransactionType;
  paymentMethod: PaymentMethod;
  installmentIndex: number | null;
  installmentTotal: number | null;
}

export interface ImportError {
  line: number;
  message: string;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  errors: ImportError[];
}

// ─── Parsing ──────────────────────────────────────────────────────────────────

/** CSV com aspas (RFC 4180). O separador (`,` ou `;`) vem do cabeçalho. */
export function parseCsv(text: string): { line: number; cells: string[] }[] {
  const source = text.replace(/^\uFEFF/, '');
  const header = source.split('\n', 1)[0];
  const separator = header.split(';').length > header.split(',').length ? ';' : ',';

  const rows: { line: number; cells: string[] }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;

  const endRow = () => {
    cells.push(cell);
    if (cells.some((c) => c.trim() !== '')) rows.push({ line: rowLine, cells });
    cells = [];
    cell = '';
  };

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (char === '\n') line++;

    if (quoted) {
      if (char === '"' && source[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"' && cell === '') quoted = true;
    else if (char === separator) {
      cells.push(cell);
      cell = '';
    } else if (char === '\n') {
      endRow();
      rowLine = line;
    } else if (char !== '\r') cell += char;
  }
  endRow();
  return rows;
}

const TYPES: Record<string, TransactionType> = {
  essential: 'ESSENTIAL',
  essencial: 'ESSENTIAL',
  non_essential: 'NON_ESSENTIAL',
  'nao essencial': 'NON_ESSENTIAL',
  income: 'INCOME',
  receita: 'INCOME',
};

const METHODS: Record<string, PaymentMethod> = {
  credit_card: 'CREDIT_CARD',
  credito: 'CREDIT_CARD',
  cartao: 'CREDIT_CARD',
  'cartao de credito': 'CREDIT_CARD',
  debit_card: 'DEBIT_CARD',
  debito: 'DEBIT_CARD',
  'cartao de debito': 'DEBIT_CARD',
  pix: 'PIX',
  cash: 'CASH',
  dinheiro: 'CASH',
};

/** Minúsculas e sem acentos. */
const normalize = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

/** `YYYY-MM-DD`, ISO completo (export do Ledge) ou `DD/MM/YYYY`. */
function parseDate(value: string): string | null {
  const br = value.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const iso = br
    ? `${br[3]}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`
    : value.match(/^(\d{4}-\d{2}-\d{2})(T.*)?$/)?.[1];
  if (!iso) return null;
  const date = new Date(iso);
  // Rejeita datas como 31/02, que o JavaScript "ajusta"
  if (Number.isNaN(date.getTime()) || !date.toISOString().startsWith(iso)) return null;
  // Fora dessa janela é quase certamente erro de digitação
  const now = today();
  return date >= addDays(now, -9 * 365) && date <= addDays(now, 366) ? iso : null;
}

/** Valor em reais (`1.234,56`, `R$ 10` ou `1234.56`) convertido para centavos. */
function parseReais(value: string): number | null {
  const match = value
    .replace(/R\$|\s/g, '')
    .match(/^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$|^(\d+)\.(\d{1,2})$/);
  if (!match) return null;
  const integer = (match[1] ?? match[3]).replace(/\./g, '');
  const cents = (match[2] ?? match[4] ?? '').padEnd(2, '0');
  return Number(integer) * 100 + Number(cents);
}

const COLUMN_ALIASES = {
  date: ['date', 'data'],
  description: ['description', 'descricao'],
  /** Centavos, como no export do Ledge. */
  amount: ['amount'],
  /** Reais, como numa planilha. */
  reais: ['valor'],
  type: ['type', 'tipo'],
  paymentMethod: ['payment_method', 'forma de pagamento', 'pagamento'],
  installmentIndex: ['installment_index'],
  installmentTotal: ['installment_total'],
};

export function parseRows(text: string): { rows: ImportRow[]; errors: ImportError[] } {
  const [header, ...body] = parseCsv(text);
  const fail = (message: string) => ({ rows: [], errors: [{ line: 1, message }] });
  if (!header) return fail('Empty file');
  if (body.length > MAX_IMPORT_ROWS) return fail(`Too many rows (max ${MAX_IMPORT_ROWS})`);

  const names = header.cells.map(normalize);
  const column = (key: keyof typeof COLUMN_ALIASES) =>
    names.findIndex((name) => COLUMN_ALIASES[key].includes(name));

  const missing = (['date', 'description', 'type', 'paymentMethod'] as const).filter(
    (key) => column(key) === -1,
  );
  if (column('amount') === -1 && column('reais') === -1) return fail('Missing column: valor');
  if (missing.length) return fail(`Missing columns: ${missing.join(', ')}`);

  const rows: ImportRow[] = [];
  const errors: ImportError[] = [];

  for (const { line, cells } of body) {
    const get = (key: keyof typeof COLUMN_ALIASES) => (cells[column(key)] ?? '').trim();

    // O export tem uma linha sem lançamento para cada ciclo vazio
    if (!get('date') && !get('description')) continue;

    const date = parseDate(get('date'));
    const description = get('description');
    const cents =
      column('amount') !== -1
        ? /^\d+$/.test(get('amount'))
          ? Number(get('amount'))
          : null
        : parseReais(get('reais'));
    const type = TYPES[normalize(get('type'))];
    const paymentMethod = METHODS[normalize(get('paymentMethod'))];

    const problem = !date
      ? 'Invalid date'
      : !description || description.length > 200
        ? 'Invalid description'
        : !cents || cents > 2_000_000_000
          ? 'Invalid amount'
          : !type
            ? 'Invalid type'
            : !paymentMethod
              ? 'Invalid payment method'
              : null;
    if (problem) {
      errors.push({ line, message: problem });
      continue;
    }

    const index = Number(get('installmentIndex'));
    const total = Number(get('installmentTotal'));
    const isInstallment =
      Number.isInteger(index) &&
      Number.isInteger(total) &&
      index >= 1 &&
      total >= index &&
      total <= MAX_INSTALLMENTS;

    rows.push({
      description,
      amount: cents!,
      date: date!,
      type,
      paymentMethod,
      installmentIndex: isInstallment && total > 1 ? index : null,
      installmentTotal: isInstallment && total > 1 ? total : null,
    });
  }

  return { rows, errors };
}

// ─── Parcelas ─────────────────────────────────────────────────────────────────

interface Installment {
  date: string;
  description: string;
  type: string;
  paymentMethod: string;
  installmentIndex: number | null;
  installmentTotal: number | null;
  amount: number;
}

/** O que as parcelas de uma mesma compra têm em comum. */
const purchaseKey = (row: Installment) =>
  [
    row.date,
    row.description.replace(/\s+\d+\/\d+$/, ''),
    row.installmentTotal,
    row.type,
    row.paymentMethod,
  ].join('|');

/**
 * Religa parcelas da mesma compra. Duas compras iguais no mesmo dia ficam
 * separadas porque um índice não se repete dentro do grupo.
 */
function createGrouper(existing: (Installment & { installmentGroupId: string | null })[]) {
  const groups = new Map<string, { id: string; amount: number; indexes: Set<number> }[]>();

  const join = (row: Installment, groupId: string | null): string | null => {
    if (!row.installmentIndex) return null;
    const key = purchaseKey(row);
    const list = groups.get(key) ?? [];
    groups.set(key, list);
    const free = list.filter((g) => !g.indexes.has(row.installmentIndex!));
    // Parcelas de uma compra diferem no máximo 1 centavo
    let group = groupId
      ? list.find((g) => g.id === groupId)
      : (free.find((g) => Math.abs(g.amount - row.amount) <= 1) ?? free[0]);
    if (!group) {
      group = { id: groupId ?? randomUUID(), amount: row.amount, indexes: new Set() };
      list.push(group);
    }
    group.indexes.add(row.installmentIndex);
    return group.id;
  };

  for (const row of existing) {
    if (row.installmentGroupId) join(row, row.installmentGroupId);
  }
  return (row: Installment) => join(row, null);
}

// ─── Import ───────────────────────────────────────────────────────────────────

const fingerprint = (row: {
  date: string;
  description: string;
  amount: number;
  type: string;
  paymentMethod: string;
}) => [row.date, row.description, row.amount, row.type, row.paymentMethod].join('|');

/** Desfaz a transação de uma simulação levando o resultado junto. */
class DryRunRollback extends Error {
  constructor(readonly result: Omit<ImportResult, 'errors'>) {
    super('dry run');
  }
}

/**
 * Importa tudo ou nada. Linhas que já existem são puladas, então reenviar o
 * mesmo arquivo não duplica (linhas repetidas no arquivo são respeitadas).
 * A simulação executa tudo e desfaz, para falhar exatamente como a importação.
 *
 * Retorna `null` se o usuário ainda não tem nenhum ciclo (falta o dia de corte).
 */
export async function importRows(
  userId: string,
  rows: ImportRow[],
  dryRun: boolean,
): Promise<Omit<ImportResult, 'errors'> | null> {
  try {
    return await withUserLock(userId, async (db) => {
      if (!(await db.billingCycle.findFirst({ where: { userId } }))) return null;

      const dates = [...new Set(rows.map((r) => r.date))].map((d) => new Date(d));
      const existing = (
        await db.transaction.findMany({ where: { userId, date: { in: dates } } })
      ).map((tx) => ({ ...tx, date: tx.date.toISOString().slice(0, 10) }));

      const available = new Map<string, number>();
      for (const tx of existing) {
        const key = fingerprint(tx);
        available.set(key, (available.get(key) ?? 0) + 1);
      }

      const fresh = rows.filter((row) => {
        const key = fingerprint(row);
        const count = available.get(key) ?? 0;
        if (count === 0) return true;
        available.set(key, count - 1);
        return false;
      });

      const groupOf = createGrouper(existing);
      // Por data de compra: o ciclo dela e os seguintes, já resolvidos
      const chains = new Map<string, BillingCycle[]>();
      const data = [];
      for (const row of fresh) {
        // A parcela N fica N-1 ciclos depois do ciclo da compra
        const offset = (row.installmentIndex ?? 1) - 1;
        let chain = chains.get(row.date);
        if (!chain) {
          chain = [(await findOrCreateCycleForDate(db, userId, new Date(row.date)))!];
          chains.set(row.date, chain);
        }
        while (chain.length <= offset) {
          chain.push(await findOrCreateNextCycle(db, userId, chain[chain.length - 1]));
        }
        const cycle = chain[offset];
        data.push({
          ...row,
          date: new Date(row.date),
          userId,
          billingCycleId: cycle.id,
          installmentGroupId: groupOf(row),
        });
      }

      await db.transaction.createMany({ data });

      const result = { imported: fresh.length, skipped: rows.length - fresh.length };
      if (dryRun) throw new DryRunRollback(result);
      return result;
    });
  } catch (err) {
    if (err instanceof DryRunRollback) return err.result;
    throw err;
  }
}
