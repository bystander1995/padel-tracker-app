import Dexie, { type Table } from 'dexie';
import type { Dataset, Goal, Match, SnapshotReason } from '../domain/types';

export interface KVRow {
  key: 'schemaVersion' | 'profile' | 'settings' | 'meta';
  value: unknown;
}

/** Snapshot metadata (listing these is cheap — data lives in `snapshotData`). */
export interface SnapshotRow {
  id?: number;
  createdAt: string;
  reason: SnapshotReason;
  schemaVersion: number;
  matchCount: number;
  hash: string;
}

export interface SnapshotDataRow {
  id: number;
  data: Dataset;
}

/**
 * IndexedDB layout. Dexie `version()` numbers describe *indexes* only; the shape
 * of the records is versioned separately by `schemaVersion` (see migrations.ts).
 * Never remove an old `version()` block — add a new one.
 */
export class PadelDB extends Dexie {
  matches!: Table<Match, string>;
  goals!: Table<Goal, string>;
  kv!: Table<KVRow, string>;
  snapshots!: Table<SnapshotRow, number>;
  snapshotData!: Table<SnapshotDataRow, number>;

  constructor(name = 'padel-performance') {
    super(name);
    this.version(1).stores({
      matches: 'id, date, deletedAt, updatedAt',
      goals: 'month',
      kv: 'key',
      snapshots: '++id, createdAt',
      snapshotData: 'id',
    });
  }
}

let instance: PadelDB | null = null;

export function getDB(): PadelDB {
  instance ??= new PadelDB();
  return instance;
}
