import { match } from '../../test/helpers';
import { caloriesFor, currentMonthCalories, metFor, weeklyCalories } from '../calories';

describe('calories', () => {
  it('MET scales 5 → 8 with opponent rating, 6 when unrated', () => {
    expect(metFor(1)).toBe(5);
    expect(metFor(10)).toBe(8);
    expect(metFor(5.5)).toBeCloseTo(6.5);
    expect(metFor(null)).toBe(6);
  });
  it('formula: MET × 3.5 × kg / 200 × minutes', () => {
    expect(caloriesFor({ opponentRating: 10, hours: 1 }, 80)).toBeCloseTo((8 * 3.5 * 80) / 200 * 60);
  });
  it('month total and projection', () => {
    const ms = [match({ date: '2026-12-01', hours: 1, opponentRating: 1 }), match({ date: '2026-11-30', hours: 1 })];
    const r = currentMonthCalories(ms, 70, '2026-12-10');
    expect(r.total).toBeCloseTo(5 * 3.5 * 70 / 200 * 60);
    expect(r.onPaceFor).toBeCloseTo((r.total / 10) * 31);
  });
  it('weekly buckets start Monday, 12 weeks, oldest first', () => {
    const ms = [match({ date: '2026-12-14', hours: 1 }), match({ date: '2026-12-13', hours: 2 })];
    const w = weeklyCalories(ms, 70, 12, '2026-12-15');
    expect(w).toHaveLength(12);
    expect(w[11]).toMatchObject({ weekStart: '2026-12-14', matches: 1, hours: 1 });
    expect(w[10]).toMatchObject({ weekStart: '2026-12-07', matches: 1, hours: 2 });
  });
});
