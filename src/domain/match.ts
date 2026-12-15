import { isIsoDate, todayIso } from './dates';
import type { Match, MatchInput, Result } from './types';

export const setsLost = (m: Pick<Match, 'setsPlayed' | 'setsWon'>) => m.setsPlayed - m.setsWon;

/** Win if more sets won than lost, loss if fewer, draw if equal. */
export function resultOf(m: Pick<Match, 'setsPlayed' | 'setsWon'>): Result {
  const lost = setsLost(m);
  if (m.setsWon > lost) return 'W';
  if (m.setsWon < lost) return 'L';
  return 'D';
}

export const RESULT_LABEL: Record<Result, string> = { W: 'Win', D: 'Draw', L: 'Loss' };

/** "2–1 (Win)" */
export function scoreLabel(m: Pick<Match, 'setsPlayed' | 'setsWon'>): string {
  return `${m.setsWon}–${setsLost(m)} (${RESULT_LABEL[resultOf(m)]})`;
}

/** A rating of 0, blank or non-numeric means "no rating". */
export function normaliseRating(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  if (!Number.isFinite(n) || n === 0) return null;
  return n;
}

export function isOnStep(n: number, step: number): boolean {
  return Math.abs(n / step - Math.round(n / step)) < 1e-9;
}

export interface ValidationOptions {
  today?: string;
  /** Require opponent ratings on 0.5 steps and personal ratings as whole numbers (the in-app form). */
  strictSteps?: boolean;
}

/** Returns a list of human-readable problems; empty means valid. */
export function validateMatch(m: MatchInput, opts: ValidationOptions = {}): string[] {
  const errors: string[] = [];
  const today = opts.today ?? todayIso();
  if (!isIsoDate(m.date)) errors.push('Date is not a valid date');
  else if (m.date > today) errors.push('Date is in the future');
  if (!Number.isInteger(m.setsPlayed) || m.setsPlayed < 1) errors.push('Sets played must be a whole number of at least 1');
  if (!Number.isInteger(m.setsWon) || m.setsWon < 0) errors.push('Sets won must be a whole number of 0 or more');
  else if (Number.isInteger(m.setsPlayed) && m.setsWon > m.setsPlayed) errors.push('Sets won cannot exceed sets played');
  if (!Number.isFinite(m.hours) || m.hours <= 0) errors.push('Hours must be positive');
  else if (m.hours > 24) errors.push('Hours must be 24 or less');
  for (const [label, v, step] of [
    ['Opponent rating', m.opponentRating, 0.5],
    ['Personal rating', m.performanceRating, 1],
  ] as const) {
    if (v === null) continue;
    if (!Number.isFinite(v) || v < 1 || v > 10) errors.push(`${label} must be between 1 and 10`);
    else if (opts.strictSteps && !isOnStep(v, step)) errors.push(`${label} must be in steps of ${step}`);
  }
  return errors;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Trim strings, drop empty optional fields, round numbers sensibly. */
export function cleanInput(m: MatchInput): MatchInput {
  const out: MatchInput = {
    date: m.date,
    setsPlayed: m.setsPlayed,
    setsWon: m.setsWon,
    hours: r2(m.hours),
    opponentRating: m.opponentRating === null ? null : r2(m.opponentRating),
    performanceRating: m.performanceRating === null ? null : r2(m.performanceRating),
  };
  const partner = m.partner?.trim();
  const notes = m.notes?.trim();
  if (partner) out.partner = partner;
  if (notes) out.notes = notes;
  return out;
}

/** The de-duplication key: date + hours + sets played + sets won + opponent rating. */
export function dedupeKey(m: Pick<Match, 'date' | 'hours' | 'setsPlayed' | 'setsWon' | 'opponentRating'>): string {
  return [m.date, r2(m.hours), m.setsPlayed, m.setsWon, m.opponentRating === null ? '-' : r2(m.opponentRating)].join('|');
}

/** Sort oldest first: by date, then by creation time. */
export function chronological<T extends Pick<Match, 'date' | 'createdAt'>>(ms: readonly T[]): T[] {
  return [...ms].sort((a, b) => (a.date === b.date ? a.createdAt.localeCompare(b.createdAt) : a.date.localeCompare(b.date)));
}

export const isActive = (m: Match) => m.deletedAt === null;

export function newId(): string {
  const c = globalThis.crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}
