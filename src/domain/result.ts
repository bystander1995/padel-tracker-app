import type { Match, Result } from './types';

export function setsLost(m: Pick<Match, 'setsPlayed' | 'setsWon'>): number {
  return m.setsPlayed - m.setsWon;
}

export function matchResult(m: Pick<Match, 'setsPlayed' | 'setsWon'>): Result {
  const lost = setsLost(m);
  if (m.setsWon > lost) return 'W';
  if (m.setsWon < lost) return 'L';
  return 'D';
}

export const RESULT_LABEL: Record<Result, string> = { W: 'Win', D: 'Draw', L: 'Loss' };

/** Chronological order: by date, then by creation time. */
export function sortChrono<T extends Pick<Match, 'date' | 'createdAt'>>(ms: readonly T[]): T[] {
  return [...ms].sort((a, b) =>
    a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date),
  );
}

export interface Streak {
  result: Result;
  length: number;
}

/** Streak ending at the most recent match (draws form their own streak). */
export function currentStreak(chrono: readonly Match[]): Streak | null {
  const last = chrono[chrono.length - 1];
  if (!last) return null;
  const r = matchResult(last);
  let n = 0;
  for (let i = chrono.length - 1; i >= 0 && matchResult(chrono[i]!) === r; i--) n++;
  return { result: r, length: n };
}

/** Longest run of `target` results; any other result (including a draw) breaks it. */
export function longestStreak(chrono: readonly Match[], target: 'W' | 'L'): number {
  let best = 0;
  let run = 0;
  for (const m of chrono) {
    if (matchResult(m) === target) {
      run++;
      best = Math.max(best, run);
    } else run = 0;
  }
  return best;
}
