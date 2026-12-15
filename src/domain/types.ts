/** Current version of the stored data format. Bump it and add a migration in src/data/migrations.ts. */
export const CURRENT_SCHEMA_VERSION = 1;

export type Result = 'W' | 'D' | 'L';

export interface Match {
  id: string;
  /** ISO calendar date, YYYY-MM-DD (local, no time zone). */
  date: string;
  setsPlayed: number;
  setsWon: number;
  /** Decimal hours, > 0. */
  hours: number;
  /** 1–10 in 0.5 steps, or null when not rated. Never defaulted. */
  opponentRating: number | null;
  /** 1–10 whole numbers, or null when not rated. Never defaulted. */
  performanceRating: number | null;
  partner?: string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  schemaVersion: number;
}

/** The fields a person enters when logging or editing a match. */
export type MatchInput = Pick<
  Match,
  'date' | 'setsPlayed' | 'setsWon' | 'hours' | 'opponentRating' | 'performanceRating'
> & { partner?: string; notes?: string };

export interface MonthlyGoal {
  /** YYYY-MM */
  month: string;
  hours: number;
  updatedAt: string;
  schemaVersion: number;
}

export interface Profile {
  weightKg: number | null;
  schemaVersion: number;
}

export interface Settings {
  weightUnit: 'kg' | 'lb';
  schemaVersion: number;
}

/** Everything that belongs to the person: what a backup or snapshot holds. */
export interface AppData {
  matches: Match[];
  goals: MonthlyGoal[];
  profile: Profile;
  settings: Settings;
  lastBackupAt: string | null;
}

export const defaultProfile = (): Profile => ({ weightKg: null, schemaVersion: CURRENT_SCHEMA_VERSION });
export const defaultSettings = (): Settings => ({ weightUnit: 'kg', schemaVersion: CURRENT_SCHEMA_VERSION });
export const emptyAppData = (): AppData => ({
  matches: [],
  goals: [],
  profile: defaultProfile(),
  settings: defaultSettings(),
  lastBackupAt: null,
});
