/** Date helpers. All calendar dates are local ISO strings (YYYY-MM-DD); UK input formats only. */

const pad = (n: number) => String(n).padStart(2, '0');

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function todayIso(now: Date = new Date()): string {
  return toIsoDate(now);
}

export function isValidYmd(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false;
  if (m < 1 || m > 12 || d < 1) return false;
  const days = new Date(y, m, 0).getDate();
  return d <= days;
}

export function isIsoDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  return !!m && isValidYmd(Number(m[1]), Number(m[2]), Number(m[3]));
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Parse a date typed or exported in the UK. Accepts DD/MM/YYYY, DD/MM/YY (also with - or .),
 * ISO YYYY-MM-DD (optionally with a time part) and "15 Dec 2026". Never reads MM/DD.
 * Returns an ISO date or null.
 */
export function parseUkDate(input: string): string | null {
  const s = input.trim();
  if (!s) return null;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
  if (m) return build(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s+.*)?$/.exec(s);
  if (m) {
    let year = Number(m[3]);
    if (m[3]!.length === 2) year += 2000;
    return build(year, Number(m[2]), Number(m[1]));
  }
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s-]+([A-Za-z]{3,9})[\s-,]+(\d{2}|\d{4})$/.exec(s);
  if (m) {
    const month = MONTHS[m[2]!.slice(0, m[2]!.toLowerCase().startsWith('sept') ? 4 : 3).toLowerCase()];
    if (!month) return null;
    let year = Number(m[3]);
    if (m[3]!.length === 2) year += 2000;
    return build(year, month, Number(m[1]));
  }
  return null;
}

function build(y: number, mo: number, d: number): string | null {
  return isValidYmd(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
}

/** Date object at local midnight for an ISO date. */
export function fromIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

/** Whole days from a to b (b - a). DST-safe. */
export function daysBetween(a: string, b: string): number {
  const ua = Date.UTC(...ymd(a));
  const ub = Date.UTC(...ymd(b));
  return Math.round((ub - ua) / 86_400_000);
}

function ymd(iso: string): [number, number, number] {
  const [y, m, d] = iso.split('-').map(Number);
  return [y!, m! - 1, d!];
}

export function addDays(iso: string, n: number): string {
  const [y, m, d] = ymd(iso);
  const dt = new Date(Date.UTC(y, m, d + n));
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}

/** Monday of the week containing the date. */
export function weekStart(iso: string): string {
  const [y, m, d] = ymd(iso);
  const dow = new Date(Date.UTC(y, m, d)).getUTCDay(); // 0 = Sunday
  return addDays(iso, -((dow + 6) % 7));
}

export const monthKey = (iso: string) => iso.slice(0, 7);

export function addMonths(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number);
  const total = y! * 12 + (m! - 1) + n;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

export function daysInMonth(month: string): number {
  const [y, m] = month.split('-').map(Number);
  return new Date(y!, m!, 0).getDate();
}

/** 15/12/2026 */
export function formatUk(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

/** Mon 15 Dec 2026 */
export function formatUkLong(iso: string): string {
  return fromIsoDate(iso).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });
}

/** December 2026 */
export function formatMonth(month: string): string {
  return fromIsoDate(`${month}-01`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
}

/** 15/12/2026, 18:30 for a timestamp */
export function formatUkDateTime(ts: string): string {
  return new Date(ts).toLocaleString('en-GB', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
  });
}
