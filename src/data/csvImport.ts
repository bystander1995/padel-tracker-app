import Papa from 'papaparse';
import { parseUKDate, todayISO } from '../domain/dates';
import type { MatchInput } from '../domain/types';
import { validateMatch } from '../domain/validate';

export type Field =
  | 'date'
  | 'hours'
  | 'setsPlayed'
  | 'setsWon'
  | 'opponentRating'
  | 'performanceRating'
  | 'partner'
  | 'notes';

/** Order assumed when pasted rows have no recognisable header. */
export const DEFAULT_ORDER: Field[] = [
  'date',
  'setsPlayed',
  'setsWon',
  'hours',
  'opponentRating',
  'performanceRating',
  'partner',
  'notes',
];

export const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Map a header cell to a field, or null if unrecognised. Order of checks matters. */
export function detectField(header: string): Field | null {
  const h = normaliseHeader(header);
  if (!h) return null;
  if (h === 'date' || h === 'day' || h === 'matchdate') return 'date';
  if (h.includes('opp')) return 'opponentRating';
  if (h.includes('personal') || h.includes('performance') || h === 'myrating' || h === 'me' || h === 'self')
    return 'performanceRating';
  if (h.includes('partner')) return 'partner';
  if (h.startsWith('note') || h.startsWith('comment')) return 'notes';
  if (h.includes('setswon') || h === 'won' || h === 'wonsets') return 'setsWon';
  if (h.includes('setsplayed') || h === 'sets' || h === 'totalsets' || h === 'played') return 'setsPlayed';
  if (h.startsWith('hour') || h === 'hrs' || h === 'duration' || h === 'time') return 'hours';
  if (h.includes('date')) return 'date';
  return null;
}

export interface CsvRow {
  /** 1-based line number in the source text. */
  line: number;
  input: MatchInput | null;
  errors: string[];
  warnings: string[];
}

export interface CsvParseResult {
  columns: Partial<Record<Field, number>>;
  headerDetected: boolean;
  rows: CsvRow[];
}

function parseNumber(raw: string): number | null {
  const s = raw.trim().replace(',', '.');
  if (!s) return null;
  // h:mm durations ("1:30")
  const hm = /^(\d+):(\d{1,2})$/.exec(s);
  if (hm) return Number(hm[1]) + Number(hm[2]) / 60;
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

function roundTo(n: number, step: number) {
  return Math.round(n / step) * step;
}

function parseRating(
  raw: string | undefined,
  label: string,
  step: number,
  errors: string[],
  warnings: string[],
): number | null {
  if (raw === undefined) return null;
  const n = parseNumber(raw);
  if (n === null) return null; // blank → no rating
  if (Number.isNaN(n)) {
    errors.push(`${label} "${raw}" is not a number`);
    return null;
  }
  if (n === 0) {
    errors.push(`${label} is 0 (leave the cell blank for "no rating")`);
    return null;
  }
  if (n < 1 || n > 10) {
    errors.push(`${label} ${n} is outside 1–10`);
    return null;
  }
  const r = roundTo(n, step);
  if (Math.abs(r - n) > 1e-9) warnings.push(`${label} ${n} rounded to ${r}`);
  return r;
}

function rowIsBlank(cells: string[]) {
  return cells.every((c) => !c || !c.trim());
}

/**
 * Parse CSV or pasted spreadsheet rows (tab or comma separated).
 * Dates are read as UK (DD/MM/YYYY, DD/MM/YY) or ISO; never US order.
 */
export function parseMatchesCsv(text: string, today: string = todayISO()): CsvParseResult {
  const parsed = Papa.parse<string[]>(text.replace(/^﻿/, '').trim(), {
    skipEmptyLines: false,
    delimitersToGuess: ['\t', ',', ';', '|'],
  });
  const lines = parsed.data;
  const first = lines[0] ?? [];
  const columns: Partial<Record<Field, number>> = {};
  first.forEach((cell, i) => {
    const f = detectField(cell ?? '');
    if (f && columns[f] === undefined) columns[f] = i;
  });
  const headerDetected = columns.date !== undefined && Object.keys(columns).length >= 3;
  if (!headerDetected) {
    for (const k of Object.keys(columns)) delete columns[k as Field];
    DEFAULT_ORDER.forEach((f, i) => (columns[f] = i));
  }

  const rows: CsvRow[] = [];
  const start = headerDetected ? 1 : 0;
  for (let li = start; li < lines.length; li++) {
    const cells = (lines[li] ?? []).map((c) => (c ?? '').trim());
    if (rowIsBlank(cells)) continue;
    const errors: string[] = [];
    const warnings: string[] = [];
    const cell = (f: Field) => (columns[f] === undefined ? undefined : cells[columns[f]!]);

    const rawDate = cell('date') ?? '';
    const date = parseUKDate(rawDate);
    if (!date) errors.push(rawDate ? `Date "${rawDate}" is not DD/MM/YYYY` : 'Missing date');

    const int = (f: Field, label: string): number => {
      const raw = cell(f) ?? '';
      const n = parseNumber(raw);
      if (n === null) {
        errors.push(`Missing ${label}`);
        return NaN;
      }
      if (Number.isNaN(n) || !Number.isInteger(n)) {
        errors.push(`${label} "${raw}" is not a whole number`);
        return NaN;
      }
      return n;
    };
    const setsPlayed = int('setsPlayed', 'sets played');
    const setsWon = int('setsWon', 'sets won');
    const rawHours = cell('hours') ?? '';
    const hours = parseNumber(rawHours);
    if (hours === null) errors.push('Missing hours');
    else if (Number.isNaN(hours)) errors.push(`Hours "${rawHours}" is not a number`);

    const opponentRating = parseRating(cell('opponentRating'), 'Opponent rating', 0.5, errors, warnings);
    const performanceRating = parseRating(cell('performanceRating'), 'Personal rating', 1, errors, warnings);

    let input: MatchInput | null = null;
    if (!errors.length && date) {
      input = { date, setsPlayed, setsWon, hours: hours!, opponentRating, performanceRating };
      const partner = cell('partner');
      const notes = cell('notes');
      if (partner) input.partner = partner;
      if (notes) input.notes = notes;
      errors.push(...validateMatch(input, today));
      if (errors.length) input = null;
    }
    rows.push({ line: li + 1, input, errors, warnings });
  }
  return { columns, headerDetected, rows };
}
