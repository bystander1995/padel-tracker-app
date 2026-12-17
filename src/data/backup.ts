/** Backup files (JSON + CSV) and JSON import planning. */
import Papa from 'papaparse';
import { chronological, dedupeKey, resultOf, setsLost, validateMatch } from '../domain/match';
import { CURRENT_SCHEMA_VERSION, type AppData, type Match, type MonthlyGoal } from '../domain/types';
import { MigrationError, migrateData, versionOf } from './migrations';
import type { Store } from './store';
import { IS_BETA } from '../flavour';

export const APP_ID = 'padel-performance';

export interface BackupFile extends AppData {
  app: typeof APP_ID;
  schemaVersion: number;
  exportedAt: string;
}

export function buildBackup(data: AppData, exportedAt: string): BackupFile {
  return { app: APP_ID, schemaVersion: CURRENT_SCHEMA_VERSION, exportedAt, ...data };
}

const FILE_PREFIX = IS_BETA ? 'court-log-video-BETA' : 'padel-performance';
export const backupFileName = (today: string) => `${FILE_PREFIX}-backup-${today}.json`;
export const csvFileName = (today: string) => `${FILE_PREFIX}-matches-${today}.csv`;

export const CSV_HEADERS = [
  'Date', 'Sets Played', 'Sets Won', 'Sets Lost', 'Result', 'Hours',
  'Opponent Rating', 'Personal Rating', 'Partner', 'Notes',
] as const;

/** CSV of active matches. Dates are ISO (unambiguous in any spreadsheet); blank = no rating. */
export function matchesToCsv(matches: Match[]): string {
  const rows = chronological(matches.filter((m) => m.deletedAt === null)).map((m) => [
    m.date, m.setsPlayed, m.setsWon, setsLost(m), { W: 'Win', D: 'Draw', L: 'Loss' }[resultOf(m)], m.hours,
    m.opponentRating ?? '', m.performanceRating ?? '', m.partner ?? '', m.notes ?? '',
  ]);
  return Papa.unparse({ fields: [...CSV_HEADERS], data: rows }, { newline: '\r\n' });
}

/** Produce both backup files and record the backup time. */
export async function exportBackup(store: Store): Promise<{ json: string; csv: string; jsonName: string; csvName: string }> {
  const at = store.now();
  const data = await store.readAll();
  const backup = buildBackup({ ...data, lastBackupAt: at }, at);
  const json = JSON.stringify(backup, null, 2);
  const csv = matchesToCsv(data.matches);
  await store.markBackedUp(at);
  const today = store.today();
  return { json, csv, jsonName: backupFileName(today), csvName: csvFileName(today) };
}

// ---------------- import planning ----------------

export interface SkippedRow {
  /** Row number in the source (1-based data row for CSV, match index + 1 for JSON). */
  row: number;
  reason: string;
  raw?: string;
}

export interface ImportPlan {
  source: 'json' | 'csv';
  mode: 'merge' | 'replace';
  /** Matches that will be written. */
  toAdd: Match[];
  goalsToAdd: MonthlyGoal[];
  duplicates: SkippedRow[];
  invalid: SkippedRow[];
  warnings: SkippedRow[];
  /** For replace: the full data set that will become current. */
  replacement?: AppData;
  /** For replace: how many current active matches will be replaced. */
  replacingCount?: number;
}

export class ImportError extends Error {}

export function parseBackupJson(text: string): { data: AppData; fromVersion: number } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ImportError('This file is not valid JSON.');
  }
  if (typeof raw !== 'object' || raw === null || !Array.isArray((raw as { matches?: unknown }).matches)) {
    throw new ImportError('This does not look like a Padel Performance backup (no matches list found).');
  }
  const app = (raw as { app?: unknown }).app;
  if (app !== undefined && app !== APP_ID) throw new ImportError('This backup is from a different app.');
  const fromVersion = versionOf(raw);
  try {
    return { data: migrateData(raw, fromVersion), fromVersion };
  } catch (e) {
    if (e instanceof MigrationError) throw new ImportError(e.message);
    throw e;
  }
}

/** Check a stored-shape match from a backup. */
function checkStoredMatch(m: Match, today: string): string[] {
  const problems = validateMatch(m, { today });
  if (typeof m.id !== 'string' || !m.id) problems.push('Missing id');
  if (typeof m.createdAt !== 'string' || typeof m.updatedAt !== 'string') problems.push('Missing timestamps');
  return problems;
}

export async function planJsonImport(store: Store, text: string, mode: 'merge' | 'replace'): Promise<ImportPlan> {
  const { data } = parseBackupJson(text);
  const today = store.today();
  const invalid: SkippedRow[] = [];
  const valid: Match[] = [];
  data.matches.forEach((m, i) => {
    const problems = checkStoredMatch(m, today);
    if (problems.length) invalid.push({ row: i + 1, reason: problems.join('; '), raw: summarise(m) });
    else valid.push(m);
  });

  if (mode === 'replace') {
    const current = await store.activeMatches();
    return {
      source: 'json', mode, toAdd: valid, goalsToAdd: data.goals, duplicates: [], invalid, warnings: [],
      replacement: { ...data, matches: valid }, replacingCount: current.length,
    };
  }

  const existing = await store.allMatches();
  const ids = new Set(existing.map((m) => m.id));
  const keys = new Set(existing.filter((m) => m.deletedAt === null).map(dedupeKey));
  const duplicates: SkippedRow[] = [];
  const toAdd: Match[] = [];
  valid.forEach((m) => {
    const row = data.matches.indexOf(m) + 1;
    if (ids.has(m.id)) duplicates.push({ row, reason: 'Already in the app (same match)', raw: summarise(m) });
    else if (m.deletedAt === null && keys.has(dedupeKey(m))) duplicates.push({ row, reason: 'Duplicate of an existing match', raw: summarise(m) });
    else {
      toAdd.push(m);
      ids.add(m.id);
      if (m.deletedAt === null) keys.add(dedupeKey(m));
    }
  });
  const existingGoals = new Set((await store.getGoals()).map((g) => g.month));
  const goalsToAdd = data.goals.filter((g) => !existingGoals.has(g.month));
  return { source: 'json', mode, toAdd, goalsToAdd, duplicates, invalid, warnings: [] };
}

/** Apply a plan. Always snapshots first (inside the Store). */
export async function commitImport(store: Store, plan: ImportPlan): Promise<void> {
  if (plan.mode === 'replace') {
    if (!plan.replacement) throw new Error('Replace plan has no data');
    await store.replaceAll(plan.replacement, 'before-import');
    return;
  }
  await store.addMany(plan.toAdd, plan.goalsToAdd, 'before-import');
}

export function summarise(m: Partial<Match>): string {
  return `${m.date ?? '?'} · ${m.setsWon ?? '?'}/${m.setsPlayed ?? '?'} sets · ${m.hours ?? '?'}h`;
}
