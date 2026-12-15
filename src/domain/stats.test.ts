import type { Match } from './types';
import {
  avgOpponent, avgPersonal, byOpponentRating, byPartner, currentStreak, fatiguePoints, hoursRate, longestStreak,
  monthSummary, ratingMismatches, recentForm, record, restPoints, setTotals,
} from './stats';
import { caloriesFor, metFor, monthCalories, weeklyCalories } from './calories';

let n = 0;
const m = (date: string, setsPlayed: number, setsWon: number, over: Partial<Match> = {}): Match => ({
  id: `m${n++}`, date, setsPlayed, setsWon, hours: 1, opponentRating: null, performanceRating: null,
  createdAt: `${date}T10:00:${String(n % 60).padStart(2, '0')}.000Z`, updatedAt: '', deletedAt: null, schemaVersion: 1, ...over,
});

describe('records and streaks', () => {
  const ms = [
    m('2026-11-01', 3, 2), m('2026-11-02', 3, 2), m('2026-11-03', 3, 2), // W W W
    m('2026-11-04', 2, 1), // D breaks streak
    m('2026-11-05', 3, 2), // W
    m('2026-11-06', 3, 1), m('2026-11-07', 2, 0), // L L
  ];
  it('counts W/D/L with draws separate', () => {
    expect(record(ms)).toEqual({ matches: 7, wins: 4, draws: 1, losses: 2, winRate: 4 / 7 });
    expect(setTotals(ms)).toEqual({ played: 19, won: 10, lost: 9, winPct: 10 / 19 });
  });
  it('draws break win and loss streaks', () => {
    expect(longestStreak(ms, 'W')).toBe(3);
    expect(longestStreak(ms, 'L')).toBe(2);
    expect(currentStreak(ms)).toEqual({ result: 'L', count: 2 });
    expect(currentStreak([...ms, m('2026-11-08', 2, 1)])).toEqual({ result: 'D', count: 1 });
    expect(currentStreak([])).toBeNull();
  });
});

describe('averages skip missing ratings', () => {
  const ms = [
    m('2026-11-01', 3, 2, { performanceRating: 8, opponentRating: 4 }),
    m('2026-11-02', 3, 2),
    m('2026-11-03', 3, 1, { performanceRating: 4, opponentRating: 4 }),
    m('2026-11-04', 2, 1, { opponentRating: 5.5 }),
  ];
  it('averages', () => {
    expect(avgPersonal(ms)).toBe(6);
    expect(avgOpponent(ms)).toBeCloseTo(4.5);
    expect(avgPersonal([m('2026-11-01', 1, 1)])).toBeNull();
  });
  it('groups by exact opponent rating with average personal rating', () => {
    expect(byOpponentRating(ms)).toEqual([
      { key: '4', rating: 4, matches: 2, wins: 1, draws: 0, losses: 1, winRate: 0.5, avgPersonal: 6 },
      { key: '5.5', rating: 5.5, matches: 1, wins: 0, draws: 1, losses: 0, winRate: 0, avgPersonal: null },
    ]);
  });
  it('recent form uses the last 5 rated matches', () => {
    const rated = [3, 4, 5, 6, 7, 8, 9].map((r, i) => m(`2026-10-0${i + 1}`, 1, 1, { performanceRating: r }));
    const f = recentForm([...rated, m('2026-10-09', 1, 1)])!;
    expect(f.recent).toBe(7);
    expect(f.allTime).toBe(6);
    expect(f.delta).toBe(1);
  });
});

describe('other breakdowns', () => {
  it('groups partners case-insensitively', () => {
    const rows = byPartner([m('2026-11-01', 3, 2, { partner: 'sam' }), m('2026-11-02', 3, 1, { partner: 'Sam' }), m('2026-11-03', 3, 2)]);
    expect(rows).toEqual([{ key: 'Sam', matches: 2, wins: 1, draws: 0, losses: 1, winRate: 0.5, avgPersonal: null }]);
  });
  it('hours per day and week since the first match', () => {
    const r = hoursRate([m('2026-12-01', 1, 1, { hours: 7 }), m('2026-12-07', 1, 1, { hours: 7 })], '2026-12-14');
    expect(r.perDay).toBe(1);
    expect(r.perWeek).toBe(7);
  });
  it('monthly summary', () => {
    const s = monthSummary([m('2026-11-30', 3, 2, { hours: 1.5 }), m('2026-12-01', 3, 2)], '2026-11');
    expect(s.hours).toBe(1.5);
    expect(s.record.matches).toBe(1);
  });
  it('fatigue counts hours in the 7 days up to each match', () => {
    const ms = [
      m('2026-11-01', 1, 1, { hours: 2, performanceRating: 5 }),
      m('2026-11-05', 1, 1, { hours: 1, performanceRating: 6 }),
      m('2026-11-08', 1, 1, { hours: 1.5, performanceRating: 7 }), // 01/11 is 7 days before, out of window
    ];
    expect(fatiguePoints(ms).map((p) => p.x)).toEqual([2, 3, 2.5]);
    expect(restPoints(ms).map((p) => p.x)).toEqual([4, 3]);
  });
  it('rating mismatches', () => {
    const ms = [m('2026-11-01', 3, 1, { performanceRating: 8 }), m('2026-11-02', 3, 2, { performanceRating: 3 }), m('2026-11-03', 3, 2, { performanceRating: 8 })];
    const r = ratingMismatches(ms);
    expect(r.highLosses).toHaveLength(1);
    expect(r.lowWins).toHaveLength(1);
  });
});

describe('calories', () => {
  it('MET scales 5 → 8 with opponent rating, 6 when missing', () => {
    expect(metFor(1)).toBe(5);
    expect(metFor(10)).toBe(8);
    expect(metFor(5.5)).toBe(6.5);
    expect(metFor(null)).toBe(6);
  });
  it('kcal = MET × 3.5 × kg / 200 × minutes', () => {
    expect(caloriesFor({ opponentRating: null, hours: 1 }, 80)).toBeCloseTo(6 * 3.5 * 80 / 200 * 60);
  });
  it('month total, on-pace projection and Monday weeks', () => {
    const ms = [m('2026-12-01', 1, 1, { hours: 1 }), m('2026-12-14', 1, 1, { hours: 1 }), m('2026-11-30', 1, 1)];
    const mc = monthCalories(ms, 80, '2026-12-15');
    expect(mc.matches).toBe(2);
    expect(mc.onPace).toBeCloseTo((mc.total / 15) * 31);
    const weeks = weeklyCalories(ms, 80, '2026-12-15', 3);
    expect(weeks.map((w) => [w.weekStart, w.matches])).toEqual([['2026-11-30', 2], ['2026-12-07', 0], ['2026-12-14', 1]]);
  });
});
