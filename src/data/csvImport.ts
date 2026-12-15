/** CSV / pasted-rows import (from Google Sheets or the app's own CSV export). UK dates. */
import Papa from 'papaparse';
import { parseUkDate } from '../domain/dates';
import { cleanInput, dedupeKey, isOnStep, newId, validateMatch } from '../domain/match';
import { CURRENT_SCHEMA_VERSION, type Match, type MatchInput } from '../domain/types';
import { ImportError, summarise, type ImportPlan, type SkippedRow } from './backup';
import type { Store } from './store';

export type Field = 'date' | 'hours' | 'setsPlayed' | 'setsWon' | 'setsLost' | 'opponent' | 'personal' | 'partner' | 'notes';

export const normaliseHeader = (h: string) => h.toLowerCase().replace(/[^a-z0-9]/g, '');

/** Decide which field a header means. Order matters: the more specific rules come first. */
export function fieldForHeader(header: string): Field | null {
  const h = normaliseHeader(header);
  if (!h) return null;
  if (h === 'day' || h === 'playedon' || h.startsWith('date') || h.endsWith('date')) return 'date';
  if (h.includes('opp')) return 'opponent';
  if (h.includes('personal') || h.includes('performance') || h === 'myrating' || h === 'self' || h === 'selfrating') return 'personal';
  if (h.includes('partner')) return 'partner';
  if (h.startsWith('note') || h === 'comments' || h === 'comment') return 'notes';
  if (h.includes('hour') || h === 'hrs' || h === 'duration' || h === 'time') return 'hours';
  if (h.includes('won') || h === 'wins' || h === 'setswin') return 'setsWon';
  if (h.includes('lost') || h === 'losses') return 'setsLost';
  if (h.includes('played') || h === 'sets' || h === 'totalsets' || h === 'noofsets' || h === 'numberofsets') return 'setsPlayed';
  return null;
}

export interface ParsedRow {
  row: number;
  raw: string;
  input?: MatchInput;
  errors: string[];
  warnings: string[];
}

export interface ParsedCsv {
  columns: Partial<Record<Field, string>>;
  ignoredColumns: string[];
  rows: ParsedRow[];
}

const REQUIRED: Field[] = ['date', 'hours', 'setsWon'];

/** Parse "1.5", "1,5" or "1:30" (h:mm) as hours. */
export function parseHours(s: string): number | null {
  const t = s.trim();
  if (!t) return null;
  const hm = /^(\d+):(\d{1,2})$/.exec(t);
  if (hm) return Number(hm[1]) + Number(hm[2]) / 60;
  const n = Number(t.replace(',', '.').replace(/\s*(h|hrs?|hours?)$/i, ''));
  return Number.isFinite(n) ? n : null;
}

function parseNumberCell(s: string): number | null | 'bad' {
  const t = s.trim();
  if (!t) return null;
  const n = Number(t.replace(',', '.'));
  return Number.isFinite(n) ? n : 'bad';
}

export function parseMatchesCsv(text: string, today: string): ParsedCsv {
  const cleaned = text.replace(/^﻿/, '').trim();
  if (!cleaned) throw new ImportError('There is nothing to import.');
  const parsed = Papa.parse<string[]>(cleaned, { skipEmptyLines: 'greedy', delimitersToGuess: ['\t', ',', ';'] });
  const [header, ...body] = parsed.data;
  if (!header) throw new ImportError('There is nothing to import.');

  const columns: Partial<Record<Field, string>> = {};
  const index: Partial<Record<Field, number>> = {};
  const ignoredColumns: string[] = [];
  header.forEach((h, i) => {
    const f = fieldForHeader(h);
    if (f && index[f] === undefined) {
      index[f] = i;
      columns[f] = h.trim();
    } else if (h.trim()) ignoredColumns.push(h.trim());
  });
  const missing = REQUIRED.filter((f) => index[f] === undefined);
  if (index.setsPlayed === undefined && index.setsLost === undefined) missing.push('setsPlayed');
  if (missing.length) {
    const names: Record<string, string> = { date: 'Date', hours: 'Hours', setsWon: 'Sets won', setsPlayed: 'Sets played' };
    throw new ImportError(
      `Couldn't find these columns: ${missing.map((m) => names[m] ?? m).join(', ')}. The first row must be the header row from your sheet.`,
    );
  }

  const rows: ParsedRow[] = body.map((cells, i) => {
    const get = (f: Field) => (index[f] === undefined ? '' : (cells[index[f]!] ?? '').trim());
    const errors: string[] = [];
    const warnings: string[] = [];
    const raw = cells.join(' | ');

    const date = parseUkDate(get('date'));
    if (!get('date')) errors.push('Missing date');
    else if (!date) errors.push(`Unreadable date "${get('date')}" (use DD/MM/YYYY)`);

    const hours = parseHours(get('hours'));
    if (hours === null) errors.push(get('hours') ? `Unreadable hours "${get('hours')}"` : 'Missing hours');

    const won = parseNumberCell(get('setsWon'));
    let played = index.setsPlayed !== undefined ? parseNumberCell(get('setsPlayed')) : null;
    if (played === null && index.setsLost !== undefined) {
      const lost = parseNumberCell(get('setsLost'));
      if (typeof lost === 'number' && typeof won === 'number') played = won + lost;
    }
    if (won === null || won === 'bad') errors.push('Missing or unreadable sets won');
    if (played === null || played === 'bad') errors.push('Missing or unreadable sets played');

    const ratings: { opponent: number | null; personal: number | null } = { opponent: null, personal: null };
    for (const [f, label, step] of [['opponent', 'Opponent rating', 0.5], ['personal', 'Personal rating', 1]] as const) {
      const v = parseNumberCell(get(f));
      if (v === 'bad') errors.push(`${label} "${get(f)}" is not a number`);
      else if (v === 0) errors.push(`${label} is 0 (use a blank cell for "no rating")`);
      else if (v !== null) {
        ratings[f] = v;
        if (v >= 1 && v <= 10 && !isOnStep(v, step)) warnings.push(`${label} ${v} is not in steps of ${step}; kept as is`);
      }
    }

    if (errors.length) return { row: i + 1, raw, errors, warnings };
    const input = cleanInput({
      date: date!,
      hours: hours!,
      setsPlayed: played as number,
      setsWon: won as number,
      opponentRating: ratings.opponent,
      performanceRating: ratings.personal,
      partner: get('partner'),
      notes: get('notes'),
    });
    errors.push(...validateMatch(input, { today }));
    return { row: i + 1, raw, input: errors.length ? undefined : input, errors, warnings };
  });

  return { columns, ignoredColumns, rows };
}

/** Build a merge plan for CSV rows against what is already stored. */
export async function planCsvImport(store: Store, text: string): Promise<ImportPlan & { parsed: ParsedCsv }> {
  const parsed = parseMatchesCsv(text, store.today());
  const existing = await store.activeMatches();
  const keys = new Set(existing.map(dedupeKey));
  const invalid: SkippedRow[] = [];
  const duplicates: SkippedRow[] = [];
  const warnings: SkippedRow[] = [];
  const toAdd: Match[] = [];
  const ts = store.now();
  for (const r of parsed.rows) {
    if (!r.input) {
      invalid.push({ row: r.row, reason: r.errors.join('; '), raw: r.raw });
      continue;
    }
    const key = dedupeKey(r.input);
    if (keys.has(key)) {
      duplicates.push({ row: r.row, reason: 'Duplicate of an existing match', raw: summarise(r.input) });
      continue;
    }
    keys.add(key);
    r.warnings.forEach((w) => warnings.push({ row: r.row, reason: w, raw: r.raw }));
    toAdd.push({ id: newId(), ...r.input, createdAt: ts, updatedAt: ts, deletedAt: null, schemaVersion: CURRENT_SCHEMA_VERSION });
  }
  return { source: 'csv', mode: 'merge', toAdd, goalsToAdd: [], duplicates, invalid, warnings, parsed };
}
