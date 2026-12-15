import { todayISO } from '../domain/dates';
import type { Dataset, Goal, Match, MatchInput } from '../domain/types';
import { validateMatch } from '../domain/validate';
import { readDataset, writeDataset } from './dataset';
import type { PadelDB } from './db';
import { parseMatchesCsv } from './csvImport';
import { migrateDataset } from './migrations';
import { buildMatch } from './repo';
import { takeSnapshot } from './snapshots';

/** Two matches are the same if date, hours, sets played, sets won and opponent rating match. */
export function dedupeKey(m: Pick<Match, 'date' | 'hours' | 'setsPlayed' | 'setsWon' | 'opponentRating'>): string {
  return [m.date, Number(m.hours).toFixed(4), m.setsPlayed, m.setsWon, m.opponentRating ?? ''].join('|');
}

export interface SkippedRow {
  line: number | string;
  reason: string;
}

/* ---------------------------------- CSV ---------------------------------- */

export interface CsvPreview {
  kind: 'csv';
  headerDetected: boolean;
  columns: Record<string, number>;
  toAdd: MatchInput[];
  duplicates: SkippedRow[];
  invalid: SkippedRow[];
  warnings: SkippedRow[];
}

export async function previewCsv(db: PadelDB, text: string, now: Date = new Date()): Promise<CsvPreview> {
  const parsed = parseMatchesCsv(text, todayISO(now));
  const existing = new Set((await db.matches.toArray()).filter((m) => !m.deletedAt).map(dedupeKey));
  const preview: CsvPreview = {
    kind: 'csv',
    headerDetected: parsed.headerDetected,
    columns: parsed.columns as Record<string, number>,
    toAdd: [],
    duplicates: [],
    invalid: [],
    warnings: [],
  };
  for (const row of parsed.rows) {
    for (const w of row.warnings) preview.warnings.push({ line: row.line, reason: w });
    if (!row.input) {
      preview.invalid.push({ line: row.line, reason: row.errors.join('; ') });
      continue;
    }
    const key = dedupeKey(row.input);
    if (existing.has(key)) {
      preview.duplicates.push({ line: row.line, reason: 'Already logged' });
      continue;
    }
    existing.add(key); // also de-duplicate within the file
    preview.toAdd.push(row.input);
  }
  return preview;
}

export async function commitCsv(db: PadelDB, preview: CsvPreview, now: Date = new Date()): Promise<number> {
  await takeSnapshot(db, 'import', now);
  const matches = preview.toAdd.map((input, i) => buildMatch(input, new Date(now.getTime() + i)));
  await db.matches.bulkAdd(matches);
  return matches.length;
}

/* ---------------------------------- JSON --------------------------------- */

export type JsonImportMode = 'merge' | 'replace';

export interface JsonPreview {
  kind: 'json';
  incoming: Dataset;
  sourceSchemaVersion: number;
  exportedAt: string | null;
  /** merge mode */
  toAdd: Match[];
  toUpdate: Match[];
  duplicates: SkippedRow[];
  invalid: SkippedRow[];
  invalidIds: string[];
  /** replace mode: what the data will become */
  replaceCount: number;
  currentCount: number;
}

export class ImportError extends Error {}

export async function previewJson(db: PadelDB, text: string): Promise<JsonPreview> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new ImportError('This file is not valid JSON.');
  }
  const r = raw as { app?: string; schemaVersion?: number; exportedAt?: string };
  if (!raw || typeof raw !== 'object' || !('matches' in (raw as object))) {
    throw new ImportError('This is not a Padel Performance backup (no "matches").');
  }
  let incoming: Dataset;
  try {
    incoming = migrateDataset(raw);
  } catch (e) {
    throw new ImportError((e as Error).message);
  }

  const current = await db.matches.toArray();
  const byId = new Map(current.map((m) => [m.id, m]));
  const keys = new Set(current.filter((m) => !m.deletedAt).map(dedupeKey));

  const preview: JsonPreview = {
    kind: 'json',
    incoming,
    sourceSchemaVersion: r.schemaVersion ?? 0,
    exportedAt: r.exportedAt ?? null,
    toAdd: [],
    toUpdate: [],
    duplicates: [],
    invalid: [],
    invalidIds: [],
    replaceCount: incoming.matches.filter((m) => !m.deletedAt).length,
    currentCount: current.filter((m) => !m.deletedAt).length,
  };

  incoming.matches.forEach((m, i) => {
    // A backup may legitimately contain matches dated "tomorrow" relative to a
    // device with a slow clock, so only structural problems invalidate a row.
    const errs = validateMatch(m, '9999-12-31');
    const label = `#${i + 1} (${m.date})`;
    if (errs.length) {
      preview.invalid.push({ line: label, reason: errs.join('; ') });
      preview.invalidIds.push(m.id);
      return;
    }
    const existing = byId.get(m.id);
    if (existing) {
      if (m.updatedAt > existing.updatedAt) preview.toUpdate.push(m);
      else preview.duplicates.push({ line: label, reason: 'Same match already stored' });
      return;
    }
    if (!m.deletedAt && keys.has(dedupeKey(m))) {
      preview.duplicates.push({ line: label, reason: 'Duplicate of a logged match' });
      return;
    }
    if (!m.deletedAt) keys.add(dedupeKey(m));
    preview.toAdd.push(m);
  });
  preview.replaceCount -= incoming.matches.filter((m) => !m.deletedAt && preview.invalidIds.includes(m.id)).length;
  return preview;
}

export async function commitJson(
  db: PadelDB,
  preview: JsonPreview,
  mode: JsonImportMode,
  now: Date = new Date(),
): Promise<void> {
  await takeSnapshot(db, 'import', now);
  const current = await readDataset(db);
  if (mode === 'replace') {
    const invalidIds = new Set(preview.invalidIds);
    const ds: Dataset = {
      ...preview.incoming,
      matches: preview.incoming.matches.filter((m) => !invalidIds.has(m.id)),
      // keep this device's bookkeeping, but remember the newest backup time
      meta: {
        installedAt: current.meta.installedAt ?? preview.incoming.meta.installedAt,
        lastBackupAt: current.meta.lastBackupAt,
      },
    };
    await writeDataset(db, ds);
    return;
  }
  // merge
  const goals = new Map<string, Goal>(preview.incoming.goals.map((g) => [g.month, g]));
  for (const g of current.goals) goals.set(g.month, g); // local goals win
  const merged: Dataset = {
    ...current,
    matches: (() => {
      const map = new Map(current.matches.map((m) => [m.id, m]));
      for (const m of [...preview.toAdd, ...preview.toUpdate]) map.set(m.id, m);
      return [...map.values()];
    })(),
    goals: [...goals.values()],
    profile: { weightKg: current.profile.weightKg ?? preview.incoming.profile.weightKg },
  };
  await writeDataset(db, merged);
}
