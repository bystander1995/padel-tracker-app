/** Pure statistics over active matches. Null ratings are excluded from every average. */
import { addDays, daysBetween, monthKey } from './dates';
import { chronological, resultOf } from './match';
import type { Match, Result } from './types';

export interface Record3 {
  matches: number;
  wins: number;
  draws: number;
  losses: number;
  /** wins / matches, 0–1; null with no matches */
  winRate: number | null;
}

export interface SetTotals {
  played: number;
  won: number;
  lost: number;
  winPct: number | null;
}

export const mean = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

export function record(ms: readonly Match[]): Record3 {
  let wins = 0, draws = 0, losses = 0;
  for (const m of ms) {
    const r = resultOf(m);
    if (r === 'W') wins++;
    else if (r === 'D') draws++;
    else losses++;
  }
  return { matches: ms.length, wins, draws, losses, winRate: ms.length ? wins / ms.length : null };
}

export function setTotals(ms: readonly Match[]): SetTotals {
  const played = ms.reduce((a, m) => a + m.setsPlayed, 0);
  const won = ms.reduce((a, m) => a + m.setsWon, 0);
  return { played, won, lost: played - won, winPct: played ? won / played : null };
}

export const avgPersonal = (ms: readonly Match[]) => mean(ms.flatMap((m) => (m.performanceRating === null ? [] : [m.performanceRating])));
export const avgOpponent = (ms: readonly Match[]) => mean(ms.flatMap((m) => (m.opponentRating === null ? [] : [m.opponentRating])));
export const totalHours = (ms: readonly Match[]) => ms.reduce((a, m) => a + m.hours, 0);

export interface Streak {
  result: Result;
  count: number;
}

/** Current run of identical results at the end. Draws form their own run, so they break W and L streaks. */
export function currentStreak(ms: readonly Match[]): Streak | null {
  const sorted = chronological(ms);
  const last = sorted[sorted.length - 1];
  if (!last) return null;
  const r = resultOf(last);
  let count = 0;
  for (let i = sorted.length - 1; i >= 0 && resultOf(sorted[i]!) === r; i--) count++;
  return { result: r, count };
}

export function longestStreak(ms: readonly Match[], result: 'W' | 'L'): number {
  let best = 0, run = 0;
  for (const m of chronological(ms)) {
    run = resultOf(m) === result ? run + 1 : 0;
    best = Math.max(best, run);
  }
  return best;
}

/** Averages since the first logged match, counting today. */
export function hoursRate(ms: readonly Match[], today: string): { perDay: number | null; perWeek: number | null } {
  if (!ms.length) return { perDay: null, perWeek: null };
  const first = chronological(ms)[0]!.date;
  const days = Math.max(1, daysBetween(first, today) + 1);
  const perDay = totalHours(ms) / days;
  return { perDay, perWeek: perDay * 7 };
}

export interface RecentForm {
  recent: number;
  allTime: number;
  /** recent - allTime */
  delta: number;
  count: number;
}

export function recentForm(ms: readonly Match[], n = 5): RecentForm | null {
  const rated = chronological(ms).filter((m) => m.performanceRating !== null);
  if (!rated.length) return null;
  const last = rated.slice(-n);
  const recent = mean(last.map((m) => m.performanceRating!))!;
  const allTime = mean(rated.map((m) => m.performanceRating!))!;
  return { recent, allTime, delta: recent - allTime, count: last.length };
}

export interface GroupRow extends Record3 {
  key: string;
  avgPersonal: number | null;
}

/** One row per exact opponent rating logged; unrated matches are left out. */
export function byOpponentRating(ms: readonly Match[]): (GroupRow & { rating: number })[] {
  const groups = new Map<number, Match[]>();
  for (const m of ms) {
    if (m.opponentRating === null) continue;
    groups.set(m.opponentRating, [...(groups.get(m.opponentRating) ?? []), m]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => a - b)
    .map(([rating, g]) => ({ key: String(rating), rating, ...record(g), avgPersonal: avgPersonal(g) }));
}

/** Partners grouped case-insensitively; matches without a partner are left out. */
export function byPartner(ms: readonly Match[]): GroupRow[] {
  const groups = new Map<string, { name: string; ms: Match[] }>();
  for (const m of chronological(ms)) {
    const name = m.partner?.trim();
    if (!name) continue;
    const k = name.toLowerCase();
    const g = groups.get(k) ?? { name, ms: [] };
    g.ms.push(m);
    g.name = name; // most recent spelling
    groups.set(k, g);
  }
  return [...groups.values()]
    .map((g) => ({ key: g.name, ...record(g.ms), avgPersonal: avgPersonal(g.ms) }))
    .sort((a, b) => b.matches - a.matches || a.key.localeCompare(b.key));
}

export interface TrendPoint {
  id: string;
  index: number;
  date: string;
  result: Result;
  personal: number | null;
  opponent: number | null;
}

export function trend(ms: readonly Match[]): TrendPoint[] {
  return chronological(ms).map((m, index) => ({
    id: m.id, index, date: m.date, result: resultOf(m), personal: m.performanceRating, opponent: m.opponentRating,
  }));
}

export interface MonthSummary {
  month: string;
  record: Record3;
  sets: SetTotals;
  hours: number;
}

export function monthSummary(ms: readonly Match[], month: string): MonthSummary {
  const inMonth = ms.filter((m) => monthKey(m.date) === month);
  return { month, record: record(inMonth), sets: setTotals(inMonth), hours: totalHours(inMonth) };
}

export interface ScatterPoint {
  id: string;
  date: string;
  x: number;
  y: number;
  result: Result;
}

/** Hours played in the 7 days up to and including each match (counting earlier matches that day), vs personal rating. */
export function fatiguePoints(ms: readonly Match[]): ScatterPoint[] {
  const sorted = chronological(ms);
  return sorted.flatMap((m, i) => {
    if (m.performanceRating === null) return [];
    const from = addDays(m.date, -6);
    const load = sorted.slice(0, i + 1).filter((o) => o.date >= from).reduce((a, o) => a + o.hours, 0);
    return [{ id: m.id, date: m.date, x: Math.round(load * 100) / 100, y: m.performanceRating, result: resultOf(m) }];
  });
}

/** Days since the previous match vs personal rating. The first match has no previous one. */
export function restPoints(ms: readonly Match[]): ScatterPoint[] {
  const sorted = chronological(ms);
  return sorted.flatMap((m, i) => {
    if (i === 0 || m.performanceRating === null) return [];
    return [{ id: m.id, date: m.date, x: daysBetween(sorted[i - 1]!.date, m.date), y: m.performanceRating, result: resultOf(m) }];
  });
}

/** Rated 7+ but lost, or rated 4 or lower but won. Newest first. */
export function ratingMismatches(ms: readonly Match[]): { highLosses: Match[]; lowWins: Match[] } {
  const sorted = chronological(ms).reverse();
  return {
    highLosses: sorted.filter((m) => m.performanceRating !== null && m.performanceRating >= 7 && resultOf(m) === 'L'),
    lowWins: sorted.filter((m) => m.performanceRating !== null && m.performanceRating <= 4 && resultOf(m) === 'W'),
  };
}

export const pct = (x: number | null, digits = 0) => (x === null ? '—' : `${(x * 100).toFixed(digits)}%`);
export const fmt = (x: number | null, digits = 1) => (x === null ? '—' : x.toFixed(digits));
