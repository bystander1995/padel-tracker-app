import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PadelDB } from '../data/db';
import type { Match, MatchInput } from '../domain/types';

let n = 0;
export function freshDB(): PadelDB {
  return new PadelDB(`test-${Date.now()}-${n++}`);
}

export function fixture(name: string): string {
  return readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8');
}

export const NOW = new Date('2026-12-15T12:00:00');

export function input(p: Partial<MatchInput> = {}): MatchInput {
  return { date: '2026-12-01', setsPlayed: 3, setsWon: 2, hours: 1.5, opponentRating: 5, performanceRating: 7, ...p };
}

let id = 0;
export function match(p: Partial<Match> = {}): Match {
  id++;
  return {
    id: `m${id}`,
    date: '2026-12-01',
    setsPlayed: 3,
    setsWon: 2,
    hours: 1.5,
    opponentRating: 5,
    performanceRating: 7,
    createdAt: `2026-12-01T10:00:${String(id % 60).padStart(2, '0')}.000Z`,
    updatedAt: `2026-12-01T10:00:00.000Z`,
    deletedAt: null,
    ...p,
  };
}
