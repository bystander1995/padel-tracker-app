/** A deterministic demo data set so the charts can be checked. Only loaded from Settings. */
import { addDays } from './dates';
import { CURRENT_SCHEMA_VERSION, type Match } from './types';

export const DEMO_PREFIX = 'demo-';

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function demoMatches(today: string, count = 64): Match[] {
  const r = rng(42);
  const partners = ['Sam', 'Alex', 'Jo', 'Priya', ''];
  const out: Match[] = [];
  let date = addDays(today, -Math.round(count * 2.6));
  for (let i = 0; i < count; i++) {
    date = addDays(date, 1 + Math.floor(r() * 4));
    if (date > today) date = today;
    const opp = Math.round((2.5 + r() * 6) * 2) / 2;
    const setsPlayed = r() < 0.25 ? 2 : 3;
    const skill = 6.2 + i * 0.02;
    const edge = skill - opp + (r() - 0.5) * 3;
    let setsWon = edge > 1 ? setsPlayed - (r() < 0.3 ? 1 : 0) : edge > -0.5 ? Math.round(setsPlayed / 2) : Math.floor(r() * 2);
    if (setsPlayed === 3 && setsWon === 2 && edge < 0) setsWon = 1;
    setsWon = Math.min(setsPlayed, Math.max(0, setsWon));
    const rated = r() > 0.12;
    const perf = rated ? Math.max(1, Math.min(10, Math.round(5.5 + edge * 0.6 + (r() - 0.5) * 3))) : null;
    const ts = `${date}T19:${String(10 + (i % 50)).padStart(2, '0')}:00.000Z`;
    out.push({
      id: `${DEMO_PREFIX}${i + 1}`,
      date,
      setsPlayed,
      setsWon,
      hours: [1, 1.25, 1.5, 1.5, 2][Math.floor(r() * 5)]!,
      opponentRating: r() > 0.1 ? opp : null,
      performanceRating: perf,
      ...(partners[i % partners.length] ? { partner: partners[i % partners.length] } : {}),
      ...(r() > 0.8 ? { notes: ['Great lobs today', 'Struggled at the net', 'Windy outdoor court', 'Serve felt good'][Math.floor(r() * 4)] } : {}),
      createdAt: ts,
      updatedAt: ts,
      deletedAt: null,
      schemaVersion: CURRENT_SCHEMA_VERSION,
    });
  }
  // A couple of rating mismatches so that list has something to show.
  if (out.length > 20) {
    Object.assign(out[count - 6]!, { setsPlayed: 3, setsWon: 1, performanceRating: 8 });
    Object.assign(out[count - 15]!, { setsPlayed: 3, setsWon: 2, performanceRating: 3 });
  }
  return out;
}
