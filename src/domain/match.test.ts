import { dedupeKey, normaliseRating, resultOf, scoreLabel, validateMatch } from './match';
import { input } from '../test/helpers';

describe('match rules', () => {
  it('works out win, draw and loss', () => {
    expect(resultOf({ setsPlayed: 3, setsWon: 2 })).toBe('W');
    expect(resultOf({ setsPlayed: 2, setsWon: 1 })).toBe('D');
    expect(resultOf({ setsPlayed: 3, setsWon: 1 })).toBe('L');
    expect(scoreLabel({ setsPlayed: 3, setsWon: 2 })).toBe('2–1 (Win)');
    expect(scoreLabel({ setsPlayed: 4, setsWon: 2 })).toBe('2–2 (Draw)');
  });

  it('treats 0 and blank ratings as no rating', () => {
    expect(normaliseRating(0)).toBeNull();
    expect(normaliseRating('')).toBeNull();
    expect(normaliseRating(null)).toBeNull();
    expect(normaliseRating('6.5')).toBe(6.5);
  });

  it('validates', () => {
    const today = '2026-12-15';
    expect(validateMatch(input(), { today })).toEqual([]);
    expect(validateMatch(input({ setsWon: 4 }), { today })).toContain('Sets won cannot exceed sets played');
    expect(validateMatch(input({ hours: 0 }), { today })).toContain('Hours must be positive');
    expect(validateMatch(input({ date: '2026-12-16' }), { today })).toContain('Date is in the future');
    expect(validateMatch(input({ opponentRating: 4.3 }), { today, strictSteps: true })).toContain('Opponent rating must be in steps of 0.5');
    expect(validateMatch(input({ performanceRating: 6.5 }), { today, strictSteps: true })).toContain('Personal rating must be in steps of 1');
    expect(validateMatch(input({ opponentRating: null, performanceRating: null }), { today })).toEqual([]);
  });

  it('builds the de-duplication key from date, hours, sets and opponent rating', () => {
    expect(dedupeKey(input())).toBe(dedupeKey(input({ performanceRating: 2, partner: 'X' })));
    expect(dedupeKey(input())).not.toBe(dedupeKey(input({ opponentRating: null })));
  });
});
