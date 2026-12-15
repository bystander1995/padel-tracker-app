import { addDays, addMonths, daysBetween, formatUk, parseUkDate, weekStart } from './dates';

describe('parseUkDate', () => {
  it.each([
    ['15/12/2026', '2026-12-15'],
    ['01/02/2026', '2026-02-01'], // 1 February, never 2 January
    ['1/2/26', '2026-02-01'],
    ['05-11-2026', '2026-11-05'],
    ['05.11.2026', '2026-11-05'],
    ['2026-11-05', '2026-11-05'],
    ['2026-11-05T10:00:00Z', '2026-11-05'],
    ['15 Dec 2026', '2026-12-15'],
    ['3 September 2026', '2026-09-03'],
    ['29/02/2024', '2024-02-29'],
  ])('%s → %s', (input, expected) => {
    expect(parseUkDate(input)).toBe(expected);
  });

  it.each(['12/31/2026', '31/11/2026', '29/02/2026', 'yesterday', '', '2026/13/01'])('rejects %s', (input) => {
    expect(parseUkDate(input)).toBeNull();
  });
});

describe('date arithmetic', () => {
  it('counts days across DST changes', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
    expect(daysBetween('2026-10-24', '2026-10-26')).toBe(2);
  });
  it('weeks start on Monday', () => {
    expect(weekStart('2026-12-15')).toBe('2026-12-14'); // Tuesday
    expect(weekStart('2026-12-14')).toBe('2026-12-14'); // Monday
    expect(weekStart('2026-12-20')).toBe('2026-12-14'); // Sunday
  });
  it('adds days and months', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });
  it('formats UK style', () => {
    expect(formatUk('2026-12-05')).toBe('05/12/2026');
  });
});
