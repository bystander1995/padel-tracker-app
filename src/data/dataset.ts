import {
  DEFAULT_META,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  type Dataset,
  type Meta,
  type Profile,
  type Settings,
} from '../domain/types';
import type { KVRow, PadelDB } from './db';

async function kvGet<T>(db: PadelDB, key: KVRow['key'], fallback: T): Promise<T> {
  const row = await db.kv.get(key);
  return row ? (row.value as T) : fallback;
}

export async function storedSchemaVersion(db: PadelDB): Promise<number> {
  return kvGet(db, 'schemaVersion', SCHEMA_VERSION);
}

export const getProfile = (db: PadelDB) => kvGet<Profile>(db, 'profile', { ...DEFAULT_PROFILE });
export const getSettings = (db: PadelDB) => kvGet<Settings>(db, 'settings', { ...DEFAULT_SETTINGS });
export const getMeta = (db: PadelDB) => kvGet<Meta>(db, 'meta', { ...DEFAULT_META });

export async function patchMeta(db: PadelDB, patch: Partial<Meta>): Promise<void> {
  await db.transaction('rw', db.kv, async () => {
    const meta = await getMeta(db);
    await db.kv.put({ key: 'meta', value: { ...meta, ...patch } });
  });
}

/** Read everything exactly as stored (records may be in an older shape before migration). */
export async function readDataset(db: PadelDB): Promise<Dataset> {
  return db.transaction('r', [db.matches, db.goals, db.kv], async () => ({
    schemaVersion: await storedSchemaVersion(db),
    matches: await db.matches.toArray(),
    goals: await db.goals.toArray(),
    profile: { ...DEFAULT_PROFILE, ...(await getProfile(db)) },
    settings: { ...DEFAULT_SETTINGS, ...(await getSettings(db)) },
    meta: { ...DEFAULT_META, ...(await getMeta(db)) },
  }));
}

/** Atomically replace all user data with `ds` (snapshots are never touched). */
export async function writeDataset(db: PadelDB, ds: Dataset): Promise<void> {
  await db.transaction('rw', [db.matches, db.goals, db.kv], async () => {
    await db.matches.clear();
    await db.goals.clear();
    await db.matches.bulkPut(ds.matches);
    await db.goals.bulkPut(ds.goals);
    await db.kv.bulkPut([
      { key: 'schemaVersion', value: ds.schemaVersion },
      { key: 'profile', value: ds.profile },
      { key: 'settings', value: ds.settings },
      { key: 'meta', value: ds.meta },
    ]);
  });
}

export function isEmpty(ds: Dataset): boolean {
  return ds.matches.length === 0 && ds.goals.length === 0 && ds.profile.weightKg === null;
}
