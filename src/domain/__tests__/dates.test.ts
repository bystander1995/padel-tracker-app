import { addMonths, daysBetween, parseUKDate, weekStart, formatDate } from '../dates';

describe('parseUKDate', () => {
  it.each([
    ['03/02/2025', '2025-02-03'],
    ['3/2/2025', '2025-02-03'],
    ['13/02/2025', '2025-02-13'],
    ['05/03/25', '2025-03-05'],
    ['05-03-2025', '2025-03-05'],
    ['05.03.2025', '2025-03-05'],
    ['2025-03-05', '2025-03-05'],
    ['2025-03-05T10:00:00Z', '2025-03-05'],
    ['29/02/2024', '2024-02-29'],
  ])('%s → %s', (raw, iso) => expect(parseUKDate(raw)).toBe(iso));

  it.each(['02/13/2025', '29/02/2025', '31/04/2025', 'yesterday', '', '2025/03/05', '1/1'])(
    'rejects %s (never US order, never impossible dates)',
    (raw) => expect(parseUKDate(raw)).toBeNull(),
  );
});

describe('date helpers', () => {
  it('weekStart returns Monday', () => {
    expect(weekStart('2026-12-15')).toBe('2026-12-14'); // Tue → Mon
    expect(weekStart('2026-12-14')).toBe('2026-12-14'); // Mon
    expect(weekStart('2026-12-20')).toBe('2026-12-14'); // Sun
  });
  it('daysBetween across DST', () => {
    expect(daysBetween('2026-03-28', '2026-03-30')).toBe(2);
  });
  it('addMonths wraps years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });
  it('formatDate', () => expect(formatDate('2026-12-05')).toBe('5 Dec 2026'));
});
