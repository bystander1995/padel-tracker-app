/** Calorie estimates using a MET formula. Always shown as estimates. */
import { addDays, daysInMonth, monthKey, weekStart } from './dates';
import type { Match } from './types';

/** MET 5 at opponent rating 1, rising linearly to 8 at 10; 6 when the rating is missing. */
export function metFor(opponentRating: number | null): number {
  if (opponentRating === null) return 6;
  const r = Math.min(10, Math.max(1, opponentRating));
  return 5 + ((r - 1) * 3) / 9;
}

/** kcal = MET × 3.5 × kg / 200 × minutes */
export function caloriesFor(m: Pick<Match, 'opponentRating' | 'hours'>, weightKg: number): number {
  return (metFor(m.opponentRating) * 3.5 * weightKg) / 200 * m.hours * 60;
}

export const LB_PER_KG = 2.2046226218;
export const kgToLb = (kg: number) => kg * LB_PER_KG;
export const lbToKg = (lb: number) => lb / LB_PER_KG;

export interface MonthCalories {
  total: number;
  /** Projection for the whole month at the current daily rate (only meaningful for the current month). */
  onPace: number;
  matches: number;
}

export function monthCalories(ms: readonly Match[], weightKg: number, today: string): MonthCalories {
  const month = monthKey(today);
  const inMonth = ms.filter((m) => monthKey(m.date) === month);
  const total = inMonth.reduce((a, m) => a + caloriesFor(m, weightKg), 0);
  const dayOfMonth = Number(today.slice(8, 10));
  return { total, onPace: (total / dayOfMonth) * daysInMonth(month), matches: inMonth.length };
}

export interface WeekCalories {
  weekStart: string;
  matches: number;
  hours: number;
  calories: number;
}

/** The last `weeks` Monday-start weeks up to and including this week, oldest first. */
export function weeklyCalories(ms: readonly Match[], weightKg: number, today: string, weeks = 12): WeekCalories[] {
  const thisWeek = weekStart(today);
  const out: WeekCalories[] = [];
  for (let i = weeks - 1; i >= 0; i--) {
    const start = addDays(thisWeek, -7 * i);
    const end = addDays(start, 6);
    const inWeek = ms.filter((m) => m.date >= start && m.date <= end);
    out.push({
      weekStart: start,
      matches: inWeek.length,
      hours: inWeek.reduce((a, m) => a + m.hours, 0),
      calories: inWeek.reduce((a, m) => a + caloriesFor(m, weightKg), 0),
    });
  }
  return out;
}
