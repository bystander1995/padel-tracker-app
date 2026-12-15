import { normaliseRating } from '../domain/validate';
import {
  DEFAULT_META,
  DEFAULT_PROFILE,
  DEFAULT_SETTINGS,
  SCHEMA_VERSION,
  type Dataset,
  type Goal,
  type Match,
} from '../domain/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type Raw = Record<string, any>;

export class MigrationError extends Error {}

/**
 * migrations[n] turns a dataset of schemaVersion n into schemaVersion n + 1.
 * They must be pure and must never drop a match. Never edit a published migration.
 */
export const migrations: Record<number, (d: Raw) => Raw> = {
  /**
   * v1 (pre-release) → v2
   * - `opponent` / `personal` (0 = none) → `opponentRating` / `performanceRating` (null = none)
   * - adds `updatedAt` and `deletedAt`
   * - top-level `weightKg` → `profile.weightKg`; `lastBackupAt` → `meta.lastBackupAt`
   */
  1: (d) => ({
    schemaVersion: 2,
    matches: (d.matches ?? []).map((m: Raw) => {
      const { opponent, personal, ...rest } = m;
      return {
        ...rest,
        opponentRating: normaliseRating(opponent),
        performanceRating: normaliseRating(personal),
        updatedAt: m.updatedAt ?? m.createdAt,
        deletedAt: null,
      };
    }),
    goals: d.goals ?? [],
    profile: { weightKg: d.weightKg ?? null },
    settings: d.settings ?? {},
    meta: { lastBackupAt: d.lastBackupAt ?? null, installedAt: null },
  }),
};

export function detectVersion(d: Raw): number {
  const v = d.schemaVersion;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) {
    throw new MigrationError('This file has no valid schemaVersion — is it a Padel Performance backup?');
  }
  return v;
}

const num = (v: unknown, fallback = 0) => {
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const optStr = (v: unknown) => (typeof v === 'string' && v.trim() ? v : undefined);

/** Fill defaults / coerce types for a dataset already at SCHEMA_VERSION. Never drops matches. */
export function sanitize(d: Raw): Dataset {
  const nowIso = new Date().toISOString();
  const matches: Match[] = (Array.isArray(d.matches) ? d.matches : []).map((m: Raw) => {
    const createdAt = typeof m.createdAt === 'string' ? m.createdAt : nowIso;
    const match: Match = {
      id: String(m.id ?? crypto.randomUUID()),
      date: String(m.date),
      setsPlayed: num(m.setsPlayed),
      setsWon: num(m.setsWon),
      hours: num(m.hours),
      opponentRating: normaliseRating(m.opponentRating),
      performanceRating: normaliseRating(m.performanceRating),
      createdAt,
      updatedAt: typeof m.updatedAt === 'string' ? m.updatedAt : createdAt,
      deletedAt: typeof m.deletedAt === 'string' ? m.deletedAt : null,
    };
    const partner = optStr(m.partner);
    const notes = optStr(m.notes);
    if (partner) match.partner = partner;
    if (notes) match.notes = notes;
    return match;
  });
  const goals: Goal[] = (Array.isArray(d.goals) ? d.goals : [])
    .filter((g: Raw) => typeof g?.month === 'string' && num(g.hours) > 0)
    .map((g: Raw) => ({ month: g.month, hours: num(g.hours) }));
  return {
    schemaVersion: SCHEMA_VERSION,
    matches,
    goals,
    profile: { ...DEFAULT_PROFILE, ...(d.profile ?? {}) },
    settings: { ...DEFAULT_SETTINGS, ...(d.settings ?? {}) },
    meta: { ...DEFAULT_META, ...(d.meta ?? {}) },
  };
}

/** Bring any supported dataset (backup file, snapshot, stored data) up to date. */
export function migrateDataset(input: unknown): Dataset {
  if (!input || typeof input !== 'object') throw new MigrationError('Not a dataset');
  let d = input as Raw;
  let v = detectVersion(d);
  if (v > SCHEMA_VERSION) {
    throw new MigrationError(
      `This data is from a newer version of the app (schema v${v}; this app understands up to v${SCHEMA_VERSION}). Update the app first.`,
    );
  }
  while (v < SCHEMA_VERSION) {
    const step = migrations[v];
    if (!step) throw new MigrationError(`No migration from schema v${v}`);
    const before = Array.isArray(d.matches) ? d.matches.length : 0;
    d = step(d);
    const after = Array.isArray(d.matches) ? d.matches.length : 0;
    if (after !== before) throw new MigrationError(`Migration v${v} changed the match count — aborting`);
    v = detectVersion(d);
  }
  return sanitize(d);
}
