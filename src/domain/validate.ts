import { isISODate, todayISO } from './dates';
import type { MatchInput } from './types';

/** Treat 0 / NaN / undefined / '' as "no rating". */
export function normaliseRating(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n === 0) return null;
  return n;
}

export function isValidOpponentRating(r: number | null): boolean {
  return r === null || (r >= 1 && r <= 10 && Number.isInteger(r * 2));
}

export function isValidPerformanceRating(r: number | null): boolean {
  return r === null || (r >= 1 && r <= 10 && Number.isInteger(r));
}

/** Returns a list of human-readable problems (empty when valid). */
export function validateMatch(m: MatchInput, today: string = todayISO()): string[] {
  const errors: string[] = [];
  if (!isISODate(m.date)) errors.push('Date is not valid');
  else if (m.date > today) errors.push('Date cannot be in the future');
  if (!Number.isInteger(m.setsPlayed) || m.setsPlayed < 1) errors.push('Sets played must be at least 1');
  if (!Number.isInteger(m.setsWon) || m.setsWon < 0) errors.push('Sets won must be 0 or more');
  if (m.setsWon > m.setsPlayed) errors.push('Sets won cannot exceed sets played');
  if (!Number.isFinite(m.hours) || m.hours <= 0) errors.push('Hours must be positive');
  if (m.hours > 24) errors.push('Hours must be 24 or less');
  if (!isValidOpponentRating(m.opponentRating)) errors.push('Opponent rating must be 1–10 in 0.5 steps');
  if (!isValidPerformanceRating(m.performanceRating)) errors.push('Performance rating must be a whole number 1–10');
  return errors;
}
