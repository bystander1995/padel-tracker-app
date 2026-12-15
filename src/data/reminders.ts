import type { Match } from '../domain/types';

export const BACKUP_REMINDER_DAYS = 14;
export const BACKUP_REMINDER_MATCHES = 10;

export interface BackupStatus {
  due: boolean;
  daysSince: number | null;
  matchesSince: number;
}

/**
 * A backup is due when more than 14 days have passed, or 10+ matches have been added, since the
 * last export. With no backup ever, the clock starts at the first match added.
 */
export function backupStatus(matches: Match[], lastBackupAt: string | null, now: Date): BackupStatus {
  const active = matches.filter((m) => m.deletedAt === null);
  if (active.length === 0) return { due: false, daysSince: null, matchesSince: 0 };
  const since = lastBackupAt ?? active.reduce((min, m) => (m.createdAt < min ? m.createdAt : min), active[0]!.createdAt);
  const matchesSince = lastBackupAt ? active.filter((m) => m.createdAt > lastBackupAt).length : active.length;
  const daysSince = Math.floor((now.getTime() - Date.parse(since)) / 86_400_000);
  return {
    due: daysSince > BACKUP_REMINDER_DAYS || matchesSince >= BACKUP_REMINDER_MATCHES,
    daysSince: lastBackupAt ? daysSince : null,
    matchesSince,
  };
}
