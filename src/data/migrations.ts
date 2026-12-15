/**
 * Data migrations. Every stored record and every backup file carries a schemaVersion.
 * To change the data shape:
 *   1. bump CURRENT_SCHEMA_VERSION in src/domain/types.ts
 *   2. append a migration { from: N, to: N + 1, up } to MIGRATIONS below
 *   3. add a fixture in fixtures/ at the old version and a test that migrates it.
 * Migrations must never drop information: carry unknown fields forward.
 */
import { isIsoDate, parseUkDate } from '../domain/dates';
import { newId, normaliseRating } from '../domain/match';
import { CURRENT_SCHEMA_VERSION, type AppData } from '../domain/types';

type Loose = Record<string, unknown>;

export interface Migration {
  from: number;
  to: number;
  /** Transform a whole data set (matches, goals, profile, settings, lastBackupAt). */
  up(data: Loose, ctx: { now: string }): Loose;
}

export class MigrationError extends Error {}

const isObj = (v: unknown): v is Loose => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown): number => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
const str = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() !== '' ? v.trim() : undefined);

/**
 * Version 0 is "unversioned": data written before schemaVersion existed, or a hand-made JSON file.
 * Normalise it to version 1: fill required fields, turn 0 or blank ratings into null, read UK dates.
 */
const v0to1: Migration = {
  from: 0,
  to: 1,
  up(data, { now }) {
    const matches = (Array.isArray(data.matches) ? data.matches : []).filter(isObj).map((m) => {
      const rawDate = typeof m.date === 'string' ? m.date : '';
      const date = isIsoDate(rawDate) ? rawDate : (parseUkDate(rawDate) ?? rawDate);
      const createdAt = str(m.createdAt) ?? now;
      const out: Loose = {
        ...m,
        id: str(m.id) ?? newId(),
        date,
        setsPlayed: num(m.setsPlayed),
        setsWon: num(m.setsWon),
        hours: num(m.hours),
        opponentRating: normaliseRating(m.opponentRating),
        performanceRating: normaliseRating(m.performanceRating),
        createdAt,
        updatedAt: str(m.updatedAt) ?? createdAt,
        deletedAt: str(m.deletedAt) ?? null,
        schemaVersion: 1,
      };
      const partner = str(m.partner);
      const notes = str(m.notes);
      if (partner) out.partner = partner;
      else delete out.partner;
      if (notes) out.notes = notes;
      else delete out.notes;
      return out;
    });

    // Goals may be an array of { month, hours } or a map { "2026-12": 20 }.
    let goalsIn: Loose[] = [];
    if (Array.isArray(data.goals)) goalsIn = data.goals.filter(isObj);
    else if (isObj(data.goals)) goalsIn = Object.entries(data.goals).map(([month, hours]) => ({ month, hours }));
    const goals = goalsIn
      .filter((g) => typeof g.month === 'string' && /^\d{4}-\d{2}$/.test(g.month) && num(g.hours) > 0)
      .map((g) => ({ ...g, hours: num(g.hours), updatedAt: str(g.updatedAt) ?? now, schemaVersion: 1 }));

    const p = isObj(data.profile) ? data.profile : {};
    const w = num(p.weightKg);
    const s = isObj(data.settings) ? data.settings : {};
    return {
      ...data,
      matches,
      goals,
      profile: { ...p, weightKg: w > 0 ? w : null, schemaVersion: 1 },
      settings: { ...s, weightUnit: s.weightUnit === 'lb' ? 'lb' : 'kg', schemaVersion: 1 },
      lastBackupAt: str(data.lastBackupAt) ?? null,
    };
  },
};

export const MIGRATIONS: Migration[] = [v0to1];

/** Read a stored or exported version number; missing means 0 (unversioned). */
export function versionOf(data: unknown): number {
  if (isObj(data) && typeof data.schemaVersion === 'number' && Number.isInteger(data.schemaVersion)) return data.schemaVersion;
  return 0;
}

/**
 * Bring a data set from `fromVersion` up to `target`, applying each migration in turn.
 * Throws MigrationError for data from a newer app version, rather than guessing.
 */
export function migrateData(
  raw: unknown,
  fromVersion: number,
  opts: { now?: string; migrations?: Migration[]; target?: number } = {},
): AppData {
  const migrations = opts.migrations ?? MIGRATIONS;
  const target = opts.target ?? CURRENT_SCHEMA_VERSION;
  const now = opts.now ?? new Date().toISOString();
  if (!isObj(raw)) throw new MigrationError('Data is not an object');
  if (fromVersion > target) {
    throw new MigrationError(
      `This data was made by a newer version of the app (format ${fromVersion}; this app reads up to ${target}). Update the app first.`,
    );
  }
  let data: Loose = structuredCloneSafe(raw);
  let v = fromVersion;
  while (v < target) {
    const step = migrations.find((m) => m.from === v);
    if (!step) throw new MigrationError(`No migration from format ${v}`);
    data = step.up(data, { now });
    v = step.to;
  }
  delete data.schemaVersion;
  delete data.app;
  delete data.exportedAt;
  return data as unknown as AppData;
}

function structuredCloneSafe<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}
