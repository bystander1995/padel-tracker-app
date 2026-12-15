import { SCHEMA_VERSION } from '../domain/types';
import { getMeta, patchMeta, readDataset, storedSchemaVersion, writeDataset } from './dataset';
import type { PadelDB } from './db';
import { migrateDataset } from './migrations';
import { maybeDailySnapshot, takeSnapshot } from './snapshots';
import { ensurePersistentStorage, type PersistStatus } from './storage';

export interface BootResult {
  migratedFrom: number | null;
  persist: PersistStatus;
  dailySnapshot: boolean;
}

/** Bring stored data up to the current schema. Snapshots the old data first. */
export async function migrateStoredData(db: PadelDB, now: Date = new Date()): Promise<number | null> {
  const from = await storedSchemaVersion(db);
  if (from === SCHEMA_VERSION) return null;
  const raw = await readDataset(db);
  // Raw records may be in the old shape; snapshot them exactly as they are.
  await takeSnapshot(db, 'migration', now, { ...raw, schemaVersion: from });
  const migrated = migrateDataset({ ...raw, schemaVersion: from });
  await writeDataset(db, migrated);
  return from;
}

export async function boot(db: PadelDB, now: Date = new Date()): Promise<BootResult> {
  await db.open();
  const migratedFrom = await migrateStoredData(db, now);
  const meta = await getMeta(db);
  if (!meta.installedAt) await patchMeta(db, { installedAt: now.toISOString() });
  if (!(await db.kv.get('schemaVersion'))) await db.kv.put({ key: 'schemaVersion', value: SCHEMA_VERSION });
  const dailySnapshot = (await maybeDailySnapshot(db, now)) !== null;
  const persist = await ensurePersistentStorage();
  return { migratedFrom, persist, dailySnapshot };
}
