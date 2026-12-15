import { PadelDB } from '../data/db';
import { Store } from '../data/store';
import type { MatchInput } from '../domain/types';

let n = 0;

/** A Store on a fresh fake-IndexedDB database with a controllable clock. */
export function makeStore(start = '2026-12-15T12:00:00.000Z') {
  const clock = { now: new Date(start) };
  const db = new PadelDB(`test-${Date.now()}-${n++}`);
  const store = new Store(db, () => clock.now);
  const advance = (ms: number) => {
    clock.now = new Date(clock.now.getTime() + ms);
  };
  const set = (iso: string) => {
    clock.now = new Date(iso);
  };
  return { store, db, clock, advance, set };
}

export const DAY = 86_400_000;

export const input = (over: Partial<MatchInput> = {}): MatchInput => ({
  date: '2026-12-01',
  setsPlayed: 3,
  setsWon: 2,
  hours: 1.5,
  opponentRating: 4,
  performanceRating: 7,
  ...over,
});
