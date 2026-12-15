import { addDays, daysBetween, monthKey, todayISO } from './dates';
import { currentStreak, longestStreak, matchResult, sortChrono, type Streak } from './result';
import type { Match, MonthKey, Result } from './types';

export const avg = (xs: readonly number[]): number | null =>
  xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null;

const pct = (n: number, d: number): number | null => (d > 0 ? (n / d) * 100 : null);

export const active = (ms: readonly Match[]) => ms.filter((m) => !m.deletedAt);

export function ratingsOf(ms: readonly Match[], key: 'performanceRating' | 'opponentRating'): number[] {
  return ms.map((m) => m[key]).filter((r): r is number => r !== null && r > 0);
}

export interface Record3 {
  W: number;
  D: number;
  L: number;
  total: number;
  winPct: number | null;
  drawPct: number | null;
  lossPct: number | null;
}

export function record(ms: readonly Match[]): Record3 {
  const r = { W: 0, D: 0, L: 0 };
  for (const m of ms) r[matchResult(m)]++;
  const total = ms.length;
  return { ...r, total, winPct: pct(r.W, total), drawPct: pct(r.D, total), lossPct: pct(r.L, total) };
}

export interface SetTotals {
  played: number;
  won: number;
  lost: number;
  winPct: number | null;
}

export function setTotals(ms: readonly Match[]): SetTotals {
  const played = ms.reduce((a, m) => a + m.setsPlayed, 0);
  const won = ms.reduce((a, m) => a + m.setsWon, 0);
  return { played, won, lost: played - won, winPct: pct(won, played) };
}

export interface Overview {
  record: Record3;
  sets: SetTotals;
  streak: Streak | null;
  longestWin: number;
  longestLoss: number;
  avgPersonal: number | null;
  avgOpponent: number | null;
  totalHours: number;
  hoursPerDay: number | null;
  hoursPerWeek: number | null;
  firstDate: string | null;
  recentForm: { avg: number | null; count: number; delta: number | null };
}

export function overview(all: readonly Match[], today: string = todayISO()): Overview {
  const ms = sortChrono(active(all));
  const totalHours = ms.reduce((a, m) => a + m.hours, 0);
  const firstDate = ms[0]?.date ?? null;
  const days = firstDate ? Math.max(1, daysBetween(firstDate, today) + 1) : 0;
  const hoursPerDay = days ? totalHours / days : null;
  const avgPersonal = avg(ratingsOf(ms, 'performanceRating'));
  const recent = ratingsOf(ms, 'performanceRating').slice(-5);
  const recentAvg = avg(recent);
  return {
    record: record(ms),
    sets: setTotals(ms),
    streak: currentStreak(ms),
    longestWin: longestStreak(ms, 'W'),
    longestLoss: longestStreak(ms, 'L'),
    avgPersonal,
    avgOpponent: avg(ratingsOf(ms, 'opponentRating')),
    totalHours,
    hoursPerDay,
    hoursPerWeek: hoursPerDay === null ? null : hoursPerDay * 7,
    firstDate,
    recentForm: {
      avg: recentAvg,
      count: recent.length,
      delta: recentAvg !== null && avgPersonal !== null ? recentAvg - avgPersonal : null,
    },
  };
}

export interface OpponentRow extends Record3 {
  rating: number;
  avgPersonal: number | null;
}

/** One row per exact opponent rating logged, ascending. Unrated matches excluded. */
export function byOpponentRating(all: readonly Match[]): OpponentRow[] {
  const groups = new Map<number, Match[]>();
  for (const m of active(all)) {
    if (m.opponentRating === null) continue;
    const g = groups.get(m.opponentRating) ?? [];
    g.push(m);
    groups.set(m.opponentRating, g);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rating, ms]) => ({ rating, ...record(ms), avgPersonal: avg(ratingsOf(ms, 'performanceRating')) }));
}

export interface PartnerRow extends Record3 {
  partner: string;
  avgPersonal: number | null;
}

/** Grouped case-insensitively; matches without a partner are excluded. */
export function byPartner(all: readonly Match[]): PartnerRow[] {
  const groups = new Map<string, { name: string; ms: Match[] }>();
  for (const m of active(all)) {
    const name = m.partner?.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    const g = groups.get(key) ?? { name, ms: [] };
    g.ms.push(m);
    groups.set(key, g);
  }
  return [...groups.values()]
    .map(({ name, ms }) => ({ partner: name, ...record(ms), avgPersonal: avg(ratingsOf(ms, 'performanceRating')) }))
    .sort((a, b) => b.total - a.total || a.partner.localeCompare(b.partner));
}

export interface TrendPoint {
  index: number;
  id: string;
  date: string;
  result: Result;
  personal: number | null;
  opponent: number | null;
}

export function trend(all: readonly Match[]): TrendPoint[] {
  return sortChrono(active(all)).map((m, index) => ({
    index,
    id: m.id,
    date: m.date,
    result: matchResult(m),
    personal: m.performanceRating,
    opponent: m.opponentRating,
  }));
}

export interface MonthSummary {
  month: MonthKey;
  matches: number;
  hours: number;
  record: Record3;
  sets: SetTotals;
}

export function monthSummary(all: readonly Match[], month: MonthKey): MonthSummary {
  const ms = active(all).filter((m) => monthKey(m.date) === month);
  return {
    month,
    matches: ms.length,
    hours: ms.reduce((a, m) => a + m.hours, 0),
    record: record(ms),
    sets: setTotals(ms),
  };
}

export interface ScatterPoint {
  id: string;
  date: string;
  x: number;
  y: number;
  result: Result;
}

/** Hours played in the 7 calendar days ending on (and including) each rated match. */
export function fatigue(all: readonly Match[]): ScatterPoint[] {
  const ms = sortChrono(active(all));
  return ms
    .filter((m) => m.performanceRating !== null)
    .map((m) => {
      const from = addDays(m.date, -6);
      const x = ms.filter((o) => o.date >= from && o.date <= m.date).reduce((a, o) => a + o.hours, 0);
      return { id: m.id, date: m.date, x, y: m.performanceRating!, result: matchResult(m) };
    });
}

/** Days since the previous match (any rating) vs personal rating. First match excluded. */
export function rest(all: readonly Match[]): ScatterPoint[] {
  const ms = sortChrono(active(all));
  const out: ScatterPoint[] = [];
  for (let i = 1; i < ms.length; i++) {
    const m = ms[i]!;
    if (m.performanceRating === null) continue;
    out.push({
      id: m.id,
      date: m.date,
      x: daysBetween(ms[i - 1]!.date, m.date),
      y: m.performanceRating,
      result: matchResult(m),
    });
  }
  return out;
}

export interface Mismatches {
  highRatedLosses: Match[];
  lowRatedWins: Match[];
}

export function mismatches(all: readonly Match[]): Mismatches {
  const ms = sortChrono(active(all)).reverse();
  return {
    highRatedLosses: ms.filter((m) => m.performanceRating !== null && m.performanceRating >= 7 && matchResult(m) === 'L'),
    lowRatedWins: ms.filter((m) => m.performanceRating !== null && m.performanceRating <= 4 && matchResult(m) === 'W'),
  };
}

/** Formatting helpers shared by UI and share card. */
export const fmtPct = (p: number | null, digits = 0) => (p === null ? '—' : `${p.toFixed(digits)}%`);
export const fmtNum = (n: number | null, digits = 1) => (n === null ? '—' : n.toFixed(digits));
export const fmtHours = (h: number) => `${Number.isInteger(h) ? h : h.toFixed(2).replace(/0$/, '')}h`;
export const fmtRating = (r: number | null) => (r === null ? '—' : Number.isInteger(r) ? String(r) : r.toFixed(1));
