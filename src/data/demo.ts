import { addDays, todayISO } from '../domain/dates';
import type { Match } from '../domain/types';
import type { PadelDB } from './db';
import { takeSnapshot } from './snapshots';

/** Deterministic PRNG so the demo looks the same each time. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PARTNERS = ['Sam', 'Alex', 'Jordan', 'Priya', undefined];
const NOTES = ['Great lobs', 'Struggled at the net', 'Windy', 'Long rallies', undefined, undefined, undefined];

export function demoMatches(count = 60, now: Date = new Date()): Match[] {
  const rnd = mulberry32(42);
  const pick = <T,>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
  const today = todayISO(now);
  const out: Match[] = [];
  let date = addDays(today, -Math.round(count * 2.6));
  for (let i = 0; i < count; i++) {
    date = addDays(date, 1 + Math.floor(rnd() * 4));
    if (date > today) date = today;
    const opp = rnd() < 0.1 ? null : Math.round((2.5 + rnd() * 5.5) * 2) / 2;
    const setsPlayed = pick([2, 2, 3, 3, 3, 4]);
    const skill = 0.62 - ((opp ?? 5) - 5) * 0.07;
    let setsWon = 0;
    for (let s = 0; s < setsPlayed; s++) if (rnd() < skill) setsWon++;
    const lost = setsPlayed - setsWon;
    const base = 5 + (setsWon - lost) * 0.8 + (rnd() - 0.5) * 3;
    const perf = rnd() < 0.12 ? null : Math.min(10, Math.max(1, Math.round(base)));
    const created = new Date(`${date}T19:00:00`).toISOString();
    const m: Match = {
      id: `demo-${i + 1}`,
      date,
      setsPlayed,
      setsWon,
      hours: pick([1, 1.25, 1.5, 1.5, 2]),
      opponentRating: opp,
      performanceRating: perf,
      createdAt: created,
      updatedAt: created,
      deletedAt: null,
    };
    const partner = pick(PARTNERS);
    const notes = pick(NOTES);
    if (partner) m.partner = partner;
    if (notes) m.notes = notes;
    out.push(m);
  }
  return out;
}

/** Adds demo matches (never automatic — only from the Settings button). */
export async function loadDemoData(db: PadelDB, now: Date = new Date()): Promise<number> {
  await takeSnapshot(db, 'demo', now);
  const ms = demoMatches(60, now);
  await db.matches.bulkPut(ms);
  return ms.length;
}
