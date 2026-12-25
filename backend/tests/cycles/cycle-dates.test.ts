import { periodAfter, periodBefore, periodContaining, today } from '../../src/lib/cycle-dates';

const d = (iso: string) => new Date(iso);
const period = (start: string, end: string) => ({ startDate: d(start), endDate: d(end) });

describe('periodContaining', () => {
  it('ends on the cut day and starts the day after the previous cut', () => {
    expect(periodContaining(d('2026-01-20'), 4)).toEqual(period('2026-01-05', '2026-02-04'));
  });

  it('includes the cut day itself', () => {
    expect(periodContaining(d('2026-02-04'), 4)).toEqual(period('2026-01-05', '2026-02-04'));
  });

  it('crosses the year boundary', () => {
    expect(periodContaining(d('2026-12-25'), 4)).toEqual(period('2026-12-05', '2027-01-04'));
  });

  it('clamps cut day 31 on short months', () => {
    expect(periodContaining(d('2026-02-10'), 31)).toEqual(period('2026-02-01', '2026-02-28'));
    expect(periodContaining(d('2028-02-10'), 31)).toEqual(period('2028-02-01', '2028-02-29'));
  });
});

describe('periodAfter / periodBefore', () => {
  it('does not drift across months of different lengths', () => {
    let current = period('2026-01-05', '2026-02-04');
    for (let i = 0; i < 12; i++) current = periodAfter(current.endDate, 4);
    expect(current).toEqual(period('2027-01-05', '2027-02-04'));
  });

  it('does not create a tiny cycle after a misaligned one', () => {
    expect(periodAfter(d('2026-04-01'), 4)).toEqual(period('2026-04-02', '2026-05-04'));
  });

  it('does not create a tiny cycle before a misaligned one', () => {
    expect(periodBefore(d('2026-03-08'), 4)).toEqual(period('2026-02-05', '2026-03-07'));
  });

  it('returns the contiguous previous period', () => {
    expect(periodBefore(d('2026-01-05'), 4)).toEqual(period('2025-12-05', '2026-01-04'));
  });
});

describe('today', () => {
  it('uses the calendar day of the time zone, not of UTC', () => {
    const lateEvening = d('2026-03-11T01:30:00Z');
    expect(today(lateEvening, 'America/Sao_Paulo')).toEqual(d('2026-03-10'));
    expect(today(lateEvening, 'UTC')).toEqual(d('2026-03-11'));
  });
});
