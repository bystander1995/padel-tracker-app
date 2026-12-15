import Papa from 'papaparse';
import { fileDate } from '../domain/dates';
import { matchResult, setsLost, sortChrono } from '../domain/result';
import type { BackupFile, Match, Meta } from '../domain/types';
import { patchMeta, readDataset } from './dataset';
import type { PadelDB } from './db';

export const BACKUP_MAX_DAYS = 14;
export const BACKUP_MAX_NEW_MATCHES = 10;

export async function buildBackup(db: PadelDB, now: Date = new Date()): Promise<BackupFile> {
  const ds = await readDataset(db);
  return { app: 'padel-performance', exportedAt: now.toISOString(), ...ds };
}

export function backupToJSON(b: BackupFile): string {
  return JSON.stringify(b, null, 2);
}

export const CSV_COLUMNS = [
  'date',
  'sets_played',
  'sets_won',
  'sets_lost',
  'result',
  'hours',
  'opponent_rating',
  'performance_rating',
  'partner',
  'notes',
  'id',
  'created_at',
  'updated_at',
] as const;

/** Active (not deleted) matches, oldest first. Blank cell = no rating. */
export function matchesToCSV(matches: readonly Match[]): string {
  const rows = sortChrono(matches.filter((m) => !m.deletedAt)).map((m) => ({
    date: m.date,
    sets_played: m.setsPlayed,
    sets_won: m.setsWon,
    sets_lost: setsLost(m),
    result: matchResult(m),
    hours: m.hours,
    opponent_rating: m.opponentRating ?? '',
    performance_rating: m.performanceRating ?? '',
    partner: m.partner ?? '',
    notes: m.notes ?? '',
    id: m.id,
    created_at: m.createdAt,
    updated_at: m.updatedAt,
  }));
  return Papa.unparse({ fields: [...CSV_COLUMNS], data: rows }, { newline: '\n' });
}

export function backupFilenames(now: Date = new Date()) {
  const d = fileDate(now);
  return { json: `padel-backup-${d}.json`, csv: `padel-matches-${d}.csv` };
}

export async function markBackedUp(db: PadelDB, now: Date = new Date()): Promise<void> {
  await patchMeta(db, { lastBackupAt: now.toISOString() });
}

export interface BackupReminder {
  due: boolean;
  daysSince: number | null;
  newMatches: number;
}

/**
 * Due when there is data and either 14+ days have passed since the last
 * backup (or since install/the first match if never backed up), or 10+
 * matches were added since then.
 */
export function backupReminder(matches: readonly Match[], meta: Meta, now: Date = new Date()): BackupReminder {
  const live = matches.filter((m) => !m.deletedAt);
  if (!live.length) return { due: false, daysSince: null, newMatches: 0 };
  const since =
    meta.lastBackupAt ??
    meta.installedAt ??
    live.reduce((min, m) => (m.createdAt < min ? m.createdAt : min), live[0]!.createdAt);
  const daysSince = Math.floor((now.getTime() - new Date(since).getTime()) / 86_400_000);
  const newMatches = meta.lastBackupAt ? live.filter((m) => m.createdAt > meta.lastBackupAt!).length : live.length;
  return {
    due: daysSince >= BACKUP_MAX_DAYS || newMatches >= BACKUP_MAX_NEW_MATCHES,
    daysSince: meta.lastBackupAt ? daysSince : null,
    newMatches,
  };
}
