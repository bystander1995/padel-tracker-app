import { match } from '../../test/helpers';
import { currentStreak, longestStreak, matchResult } from '../result';
import { byOpponentRating, byPartner, fatigue, mismatches, monthSummary, overview, rest } from '../stats';
import { validateMatch } from '../validate';

const W = (date: string, p: Partial<Parameters<typeof match>[0]> = {}) => match({ date, setsPlayed: 3, setsWon: 2, ...p });
const L = (date: string, p: Partial<Parameters<typeof match>[0]> = {}) => match({ date, setsPlayed: 3, setsWon: 1, ...p });
const D = (date: string, p: Partial<Parameters<typeof match>[0]> = {}) => match({ date, setsPlayed: 2, setsWon: 1, ...p });

describe('results and streaks', () => {
  it('classifies win/draw/loss', () => {
    expect(matchResult({ setsPlayed: 3, setsWon: 2 })).toBe('W');
    expect(matchResult({ setsPlayed: 4, setsWon: 2 })).toBe('D');
    expect(matchResult({ setsPlayed: 3, setsWon: 1 })).toBe('L');
  });
  it('draws break streaks', () => {
    const ms = [W('2026-01-01'), W('2026-01-02'), D('2026-01-03'), W('2026-01-04'), L('2026-01-05'), L('2026-01-06')];
    expect(longestStreak(ms, 'W')).toBe(2);
    expect(longestStreak(ms, 'L')).toBe(2);
    expect(currentStreak(ms)).toEqual({ result: 'L', length: 2 });
    expect(currentStreak([...ms, D('2026-01-07')])).toEqual({ result: 'D', length: 1 });
  });
});

describe('overview', () => {
  const ms = [
    W('2026-12-01', { performanceRating: 8, opponentRating: 4, hours: 2 }),
    L('2026-12-03', { performanceRating: null, opponentRating: null, hours: 1 }),
    D('2026-12-05', { performanceRating: 6, opponentRating: 5, hours: 1 }),
    W('2026-12-07', { performanceRating: 4, opponentRating: 4, deletedAt: '2026-12-08T00:00:00Z' }),
  ];
  const o = overview(ms, '2026-12-14');
  it('ignores deleted matches and nulls', () => {
    expect(o.record).toMatchObject({ W: 1, D: 1, L: 1, total: 3 });
    expect(o.avgPersonal).toBe(7);
    expect(o.avgOpponent).toBe(4.5);
    expect(o.totalHours).toBe(4);
    expect(o.sets).toEqual({ played: 8, won: 4, lost: 4, winPct: 50 });
  });
  it('hours per day since first match (inclusive)', () => {
    expect(o.hoursPerDay).toBeCloseTo(4 / 14);
    expect(o.hoursPerWeek).toBeCloseTo((4 / 14) * 7);
  });
  it('recent form uses last 5 rated matches', () => {
    expect(o.recentForm).toMatchObject({ avg: 7, count: 2, delta: 0 });
  });
  it('empty data', () => {
    const e = overview([]);
    expect(e.record.winPct).toBeNull();
    expect(e.avgPersonal).toBeNull();
    expect(e.streak).toBeNull();
  });
});

describe('breakdowns', () => {
  const ms = [
    W('2026-12-01', { opponentRating: 3, performanceRating: 8, partner: 'Sam' }),
    W('2026-12-02', { opponentRating: 3, performanceRating: null, partner: 'sam ' }),
    L('2026-12-03', { opponentRating: 3.5, performanceRating: 4, partner: 'Alex' }),
    D('2026-12-04', { opponentRating: 3, performanceRating: 6 }),
    L('2026-12-05', { opponentRating: null, performanceRating: 7 }),
  ];
  it('groups by exact opponent rating', () => {
    const rows = byOpponentRating(ms);
    expect(rows.map((r) => r.rating)).toEqual([3, 3.5]);
    expect(rows[0]).toMatchObject({ W: 2, D: 1, L: 0, total: 3, avgPersonal: 7 });
    expect(rows[0]!.winPct).toBeCloseTo(66.67, 1);
  });
  it('groups partners case-insensitively', () => {
    const rows = byPartner(ms);
    expect(rows[0]).toMatchObject({ partner: 'Sam', total: 2, W: 2, avgPersonal: 8 });
  });
  it('mismatches', () => {
    const r = mismatches(ms);
    expect(r.highRatedLosses.map((m) => m.date)).toEqual(['2026-12-05']);
    expect(r.lowRatedWins).toEqual([]);
  });
  it('fatigue counts hours in 7 days up to the match', () => {
    const f = fatigue([
      W('2026-12-01', { hours: 1, performanceRating: 5 }),
      W('2026-12-07', { hours: 2, performanceRating: 6 }),
      W('2026-12-08', { hours: 1.5, performanceRating: 7 }),
    ]);
    expect(f.map((p) => p.x)).toEqual([1, 3, 3.5]);
  });
  it('rest is days since previous match', () => {
    const r = rest([W('2026-12-01'), W('2026-12-04', { performanceRating: null }), W('2026-12-09')]);
    expect(r.map((p) => p.x)).toEqual([5]);
  });
  it('monthSummary', () => {
    const s = monthSummary(ms, '2026-12');
    expect(s.matches).toBe(5);
    expect(s.record).toMatchObject({ W: 2, D: 1, L: 2 });
  });
});

describe('validateMatch', () => {
  const base = { date: '2026-12-01', setsPlayed: 3, setsWon: 2, hours: 1, opponentRating: 5.5, performanceRating: 7 };
  it('accepts a valid match', () => expect(validateMatch(base, '2026-12-15')).toEqual([]));
  it('rejects bad values', () => {
    expect(validateMatch({ ...base, setsWon: 4 }, '2026-12-15')).toContain('Sets won cannot exceed sets played');
    expect(validateMatch({ ...base, hours: 0 }, '2026-12-15')).toContain('Hours must be positive');
    expect(validateMatch({ ...base, date: '2026-12-16' }, '2026-12-15')).toContain('Date cannot be in the future');
    expect(validateMatch({ ...base, opponentRating: 5.25 }, '2026-12-15')).toHaveLength(1);
    expect(validateMatch({ ...base, performanceRating: 6.5 }, '2026-12-15')).toHaveLength(1);
  });
});
