/**
 * Regras de calendário dos ciclos de fatura.
 *
 * Todas as datas são "datas puras" representadas como meia-noite UTC.
 * Um ciclo termina no dia de corte e começa no dia seguinte ao corte anterior.
 */

const DAY_MS = 24 * 60 * 60 * 1000;
const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

export interface Period {
  startDate: Date;
  endDate: Date;
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * DAY_MS);
}

/** Data de "hoje" no fuso do usuário, como meia-noite UTC. */
export function today(
  now: Date = new Date(),
  timeZone: string = process.env.APP_TIMEZONE || DEFAULT_TIMEZONE,
): Date {
  // en-CA formata como YYYY-MM-DD
  const isoDay = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
  return new Date(isoDay);
}

/** Dia de corte de um mês. Meses curtos usam o último dia. */
function cutDate(year: number, month: number, cutDay: number): Date {
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(cutDay, lastDay)));
}

/** Primeiro corte em `date` ou depois dela. */
function cutOnOrAfter(date: Date, cutDay: number): Date {
  const sameMonth = cutDate(date.getUTCFullYear(), date.getUTCMonth(), cutDay);
  if (sameMonth >= date) return sameMonth;
  return cutDate(date.getUTCFullYear(), date.getUTCMonth() + 1, cutDay);
}

/** Último corte antes de `date`. */
function cutBefore(date: Date, cutDay: number): Date {
  const sameMonth = cutDate(date.getUTCFullYear(), date.getUTCMonth(), cutDay);
  if (sameMonth < date) return sameMonth;
  return cutDate(date.getUTCFullYear(), date.getUTCMonth() - 1, cutDay);
}

export function periodContaining(date: Date, cutDay: number): Period {
  const endDate = cutOnOrAfter(date, cutDay);
  return { startDate: addDays(cutBefore(endDate, cutDay), 1), endDate };
}

/**
 * Ciclos antigos podem não estar alinhados ao corte. Um período de poucos
 * dias seria um ciclo inútil, então ele é unido ao período vizinho.
 */
const MIN_CYCLE_DAYS = 15;

function isTooShort({ startDate, endDate }: Period): boolean {
  return endDate.getTime() - startDate.getTime() < (MIN_CYCLE_DAYS - 1) * DAY_MS;
}

export function periodAfter(endDate: Date, cutDay: number): Period {
  const period = { startDate: addDays(endDate, 1), endDate: endDate };
  period.endDate = cutOnOrAfter(period.startDate, cutDay);
  if (isTooShort(period)) period.endDate = cutOnOrAfter(addDays(period.endDate, 1), cutDay);
  return period;
}

export function periodBefore(startDate: Date, cutDay: number): Period {
  const endDate = addDays(startDate, -1);
  const period = { startDate: addDays(cutBefore(endDate, cutDay), 1), endDate };
  if (isTooShort(period))
    period.startDate = addDays(cutBefore(cutBefore(endDate, cutDay), cutDay), 1);
  return period;
}
