import { addDays, daysInMonth, monthKey, todayISO, weekStart } from './dates';
import { active } from './stats';
import type { Match } from './types';

export const LB_PER_KG = 2.2046226218;

/** MET inferred from opponent rating: 5 at 1 → 8 at 10, 6 when unrated. */
export function metFor(opponentRating: number | null): number {
  if (opponentRating === null) return 6;
  const r = Math.min(10, Math.max(1, opponentRating));
  return 5 + ((r - 1) * 3) / 9;
}

export function caloriesFor(m: Pick<Match, 'opponentRating' | 'hours'>, weightKg: number): number {
  return ((metFor(m.opponentRating) * 3.5 * weightKg) / 200) * m.hours * 60;
}

export interface MonthCalories {
  total: number;
  matches: number;
  hours: number;
  onPaceFor: number | null;
}

export function currentMonthCalories(all: readonly Match[], weightKg: number, today: string = todayISO()): MonthCalories {
  const mk = monthKey(today);
  const ms = active(all).filter((m) => monthKey(m.date) === mk);
  const total = ms.reduce((a, m) => a + caloriesFor(m, weightKg), 0);
  const dayOfMonth = Number(today.slice(8, 10));
  return {
    total,
    matches: ms.length,
    hours: ms.reduce((a, m) => a + m.hours, 0),
    onPaceFor: ms.length ? (total / dayOfMonth) * daysInMonth(mk) : null,
  };
}

export interface WeekCalories {
  weekStart: string;
  matches: number;
  hours: number;
  calories: number;
}

/** Last `count` Monday-starting weeks, oldest first (including empty weeks). */
export function weeklyCalories(all: readonly Match[], weightKg: number, count = 12, today: string = todayISO()): WeekCalories[] {
  const thisWeek = weekStart(today);
  const weeks: WeekCalories[] = [];
  for (let i = count - 1; i >= 0; i--) {
    weeks.push({ weekStart: addDays(thisWeek, -7 * i), matches: 0, hours: 0, calories: 0 });
  }
  const index = new Map(weeks.map((w) => [w.weekStart, w]));
  for (const m of active(all)) {
    const w = index.get(weekStart(m.date));
    if (!w) continue;
    w.matches++;
    w.hours += m.hours;
    w.calories += caloriesFor(m, weightKg);
  }
  return weeks;
}
