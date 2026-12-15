import Dexie, { type Table } from 'dexie';
import type { AppData, Match, MonthlyGoal } from '../domain/types';

export interface MetaRow {
  key: string;
  value: unknown;
}

export interface Snapshot {
  id?: number;
  createdAt: string;
  reason: SnapshotReason;
  matchCount: number;
  /** Version of the data inside this snapshot (it may predate a migration). */
  schemaVersion: number;
  data: AppData;
}

export type SnapshotReason =
  | 'daily'
  | 'before-import'
  | 'before-clear'
  | 'before-delete'
  | 'before-migration'
  | 'before-restore'
  | 'before-demo'
  | 'manual';

/**
 * IndexedDB layout. To change indexes, add a new db.version(n) block below the existing ones
 * (never edit an old one). Changes to the *shape* of records go in src/data/migrations.ts.
 */
export class PadelDB extends Dexie {
  matches!: Table<Match, string>;
  goals!: Table<MonthlyGoal, string>;
  meta!: Table<MetaRow, string>;
  snapshots!: Table<Snapshot, number>;

  constructor(name = 'padel-performance') {
    super(name);
    this.version(1).stores({
      matches: 'id, date, createdAt',
      goals: 'month',
      meta: 'key',
      snapshots: '++id, createdAt',
    });
  }
}
