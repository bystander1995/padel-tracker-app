/** Current shape of everything we store. Bump + add a migration when it changes. */
export const SCHEMA_VERSION = 2;

export type ISODate = string; // YYYY-MM-DD (local calendar date)
export type ISODateTime = string; // full ISO timestamp
export type MonthKey = string; // YYYY-MM

export type Result = 'W' | 'D' | 'L';

export interface Match {
  id: string;
  date: ISODate;
  setsPlayed: number;
  setsWon: number;
  hours: number;
  /** 1–10 in 0.5 steps, or null when not rated. */
  opponentRating: number | null;
  /** 1–10 whole numbers, or null when not rated. */
  performanceRating: number | null;
  partner?: string;
  notes?: string;
  createdAt: ISODateTime;
  updatedAt: ISODateTime;
  deletedAt: ISODateTime | null;
}

export type MatchInput = Pick<
  Match,
  'date' | 'setsPlayed' | 'setsWon' | 'hours' | 'opponentRating' | 'performanceRating'
> & { partner?: string; notes?: string };

export interface Goal {
  month: MonthKey;
  hours: number;
}

export interface Profile {
  weightKg: number | null;
}

export type WeightUnit = 'kg' | 'lb';

export interface Settings {
  weightUnit: WeightUnit;
}

/** Bookkeeping values that travel with the data. */
export interface Meta {
  lastBackupAt: ISODateTime | null;
  installedAt: ISODateTime | null;
}

/** The complete user dataset — what backups and snapshots contain. */
export interface Dataset {
  schemaVersion: number;
  matches: Match[];
  goals: Goal[];
  profile: Profile;
  settings: Settings;
  meta: Meta;
}

export interface BackupFile extends Dataset {
  app: 'padel-performance';
  exportedAt: ISODateTime;
}

export type SnapshotReason =
  | 'daily'
  | 'import'
  | 'clear'
  | 'delete'
  | 'migration'
  | 'restore'
  | 'demo'
  | 'manual';

export interface Snapshot {
  id?: number;
  createdAt: ISODateTime;
  reason: SnapshotReason;
  schemaVersion: number;
  matchCount: number;
  hash: string;
  data: Dataset;
}

export const DEFAULT_PROFILE: Profile = { weightKg: null };
export const DEFAULT_SETTINGS: Settings = { weightUnit: 'kg' };
export const DEFAULT_META: Meta = { lastBackupAt: null, installedAt: null };

export function emptyDataset(): Dataset {
  return {
    schemaVersion: SCHEMA_VERSION,
    matches: [],
    goals: [],
    profile: { ...DEFAULT_PROFILE },
    settings: { ...DEFAULT_SETTINGS },
    meta: { ...DEFAULT_META },
  };
}
