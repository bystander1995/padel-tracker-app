import type { ISODate, MonthKey } from './types';

const pad = (n: number) => String(n).padStart(2, '0');

/** Local calendar date as YYYY-MM-DD (never UTC — avoids off-by-one at night). */
export function toISODate(d: Date): ISODate {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayISO(now: Date = new Date()): ISODate {
  return toISODate(now);
}

/** Parse YYYY-MM-DD to a local Date at midnight. */
export function fromISODate(s: ISODate): Date {
  const [y, m, d] = s.split('-').map(Number) as [number, number, number];
  return new Date(y, m - 1, d);
}

function isValidYMD(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (m < 1 || m > 12 || d < 1 || y < 1900 || y > 2999) return false;
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function isISODate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return !!m && isValidYMD(Number(m[1]), Number(m[2]), Number(m[3]));
}

/**
 * Parse a date typed in the UK: DD/MM/YYYY or DD/MM/YY (separators / - .),
 * or ISO YYYY-MM-DD (optionally followed by a time). Never US order.
 * Returns null when the input is not a real date.
 */
export function parseUKDate(input: string): ISODate | null {
  const s = input.trim();
  if (!s) return null;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (iso) {
    const y = Number(iso[1]), m = Number(iso[2]), d = Number(iso[3]);
    return isValidYMD(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
  }
  const uk = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/.exec(s);
  if (uk) {
    const d = Number(uk[1]), m = Number(uk[2]);
    let y = Number(uk[3]);
    if (uk[3]!.length === 2) y += 2000;
    return isValidYMD(y, m, d) ? `${y}-${pad(m)}-${pad(d)}` : null;
  }
  return null;
}

export function addDays(date: ISODate, n: number): ISODate {
  const d = fromISODate(date);
  d.setDate(d.getDate() + n);
  return toISODate(d);
}

/** Whole calendar days from a to b (b − a). */
export function daysBetween(a: ISODate, b: ISODate): number {
  const ms = fromISODate(b).getTime() - fromISODate(a).getTime();
  return Math.round(ms / 86_400_000);
}

export function monthKey(date: ISODate): MonthKey {
  return date.slice(0, 7);
}

export function addMonths(month: MonthKey, n: number): MonthKey {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(y, m - 1 + n, 1);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
}

export function daysInMonth(month: MonthKey): number {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(y, m, 0).getDate();
}

/** Monday of the week containing `date`. */
export function weekStart(date: ISODate): ISODate {
  const d = fromISODate(date);
  const dow = (d.getDay() + 6) % 7; // Mon=0 … Sun=6
  return addDays(date, -dow);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** "15 Dec 2026" */
export function formatDate(date: ISODate, withYear = true): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return `${d} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}

/** "December 2026" */
export function formatMonth(month: MonthKey): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return `${MONTHS_LONG[m - 1]} ${y}`;
}

/** Timestamp for filenames: 2026-12-15 */
export function fileDate(now: Date = new Date()): string {
  return toISODate(now);
}
