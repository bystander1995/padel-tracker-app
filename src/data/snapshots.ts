import { todayISO, toISODate } from '../domain/dates';
import type { Dataset, Snapshot, SnapshotReason } from '../domain/types';
import { getMeta, isEmpty, readDataset, writeDataset } from './dataset';
import type { PadelDB, SnapshotRow } from './db';
import { migrateDataset } from './migrations';

export const MAX_SNAPSHOTS = 30;

/** FNV-1a — fast, stable content fingerprint (not cryptographic). */
export function fnv1a(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Hash of the user data (bookkeeping `meta` excluded so a backup alone doesn't create a new snapshot). */
export function hashDataset(ds: Dataset): string {
  const matches = [...ds.matches].sort((a, b) => a.id.localeCompare(b.id));
  const goals = [...ds.goals].sort((a, b) => a.month.localeCompare(b.month));
  return fnv1a(JSON.stringify([ds.schemaVersion, matches, goals, ds.profile, ds.settings]));
}

export async function listSnapshots(db: PadelDB): Promise<SnapshotRow[]> {
  return db.snapshots.orderBy('createdAt').reverse().toArray();
}

export async function getSnapshot(db: PadelDB, id: number): Promise<Snapshot | undefined> {
  const [row, data] = await Promise.all([db.snapshots.get(id), db.snapshotData.get(id)]);
  return row && data ? { ...row, data: data.data } : undefined;
}

async function prune(db: PadelDB): Promise<void> {
  const rows = await db.snapshots.orderBy('createdAt').reverse().toArray();
  const stale = rows.slice(MAX_SNAPSHOTS).map((r) => r.id!);
  if (stale.length) {
    await db.snapshots.bulkDelete(stale);
    await db.snapshotData.bulkDelete(stale);
  }
}

/**
 * Save the full dataset to the snapshots table.
 * Skipped (returns null) when there is nothing to save, or when the data is
 * identical to the most recent snapshot.
 */
export async function takeSnapshot(
  db: PadelDB,
  reason: SnapshotReason,
  now: Date = new Date(),
  data?: Dataset,
): Promise<number | null> {
  return db.transaction('rw', [db.matches, db.goals, db.kv, db.snapshots, db.snapshotData], async () => {
    const ds = data ?? (await readDataset(db));
    if (isEmpty(ds)) return null;
    const hash = hashDataset(ds);
    const latest = await db.snapshots.orderBy('createdAt').last();
    if (latest && latest.hash === hash) return null;
    const id = await db.snapshots.add({
      createdAt: now.toISOString(),
      reason,
      schemaVersion: ds.schemaVersion,
      matchCount: ds.matches.filter((m) => !m.deletedAt).length,
      hash,
    });
    await db.snapshotData.put({ id, data: ds });
    await prune(db);
    return id;
  });
}

/** Once per calendar day on app open. */
export async function maybeDailySnapshot(db: PadelDB, now: Date = new Date()): Promise<number | null> {
  const latest = await db.snapshots.orderBy('createdAt').last();
  if (latest && toISODate(new Date(latest.createdAt)) === todayISO(now)) return null;
  return takeSnapshot(db, 'daily', now);
}

/** Replace current data with a snapshot (current data is snapshotted first). */
export async function restoreSnapshot(db: PadelDB, id: number, now: Date = new Date()): Promise<void> {
  const snap = await getSnapshot(db, id);
  if (!snap) throw new Error('Snapshot not found');
  const restored = migrateDataset(snap.data);
  await takeSnapshot(db, 'restore', now);
  // Device bookkeeping (last backup, install date) stays as it is now.
  restored.meta = await getMeta(db);
  await writeDataset(db, restored);
}
