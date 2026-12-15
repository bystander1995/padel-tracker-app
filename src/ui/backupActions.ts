import { backupFilenames, backupToJSON, buildBackup, markBackedUp, matchesToCSV } from '../data/backup';
import { getDB } from '../data/db';
import { downloadText } from './download';

/** Downloads the full JSON backup and the CSV of matches, then records lastBackupAt. */
export async function runBackup(opts: { csv?: boolean } = {}): Promise<void> {
  const db = getDB();
  const now = new Date();
  const backup = await buildBackup(db, now);
  const names = backupFilenames(now);
  downloadText(backupToJSON(backup), names.json, 'application/json');
  if (opts.csv !== false) {
    // Small delay so mobile browsers don't swallow the second download.
    await new Promise((r) => setTimeout(r, 400));
    downloadText(matchesToCSV(backup.matches), names.csv, 'text/csv');
  }
  await markBackedUp(db, now);
}
