import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CURRENT_SCHEMA_VERSION } from '../domain/types';
import { MigrationError, migrateData, versionOf, type Migration } from './migrations';

const fixture = (name: string) => JSON.parse(readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8'));
const NOW = '2026-12-15T12:00:00.000Z';

describe('migrations', () => {
  it('treats data without schemaVersion as version 0', () => {
    expect(versionOf(fixture('backup-v0-unversioned.json'))).toBe(0);
    expect(versionOf(fixture('backup-v1.json'))).toBe(1);
  });

  it('migrates the unversioned fixture to the current format without losing matches', () => {
    const data = migrateData(fixture('backup-v0-unversioned.json'), 0, { now: NOW });
    expect(data.matches).toHaveLength(3);
    const [a, b, c] = data.matches;
    expect(a).toMatchObject({
      id: 'legacy-1', date: '2026-11-03', setsPlayed: 3, setsWon: 2, hours: 1.5,
      opponentRating: null, performanceRating: 7, partner: 'Sam', deletedAt: null, schemaVersion: 1,
      createdAt: NOW, updatedAt: NOW,
    });
    expect(a).not.toHaveProperty('notes');
    expect(b!.id).toEqual(expect.any(String));
    expect(b).toMatchObject({ opponentRating: 4.5, performanceRating: null, createdAt: '2026-11-10T19:00:00.000Z' });
    expect(c).toMatchObject({ date: '2026-11-17', performanceRating: null, deletedAt: '2026-11-20T10:00:00.000Z' });
    expect(data.goals).toEqual([
      { month: '2026-11', hours: 12, updatedAt: NOW, schemaVersion: 1 },
      { month: '2026-12', hours: 15, updatedAt: NOW, schemaVersion: 1 },
    ]);
    expect(data.profile).toEqual({ weightKg: 80, schemaVersion: 1 });
    expect(data.settings).toEqual({ weightUnit: 'kg', schemaVersion: 1 });
    expect(data.lastBackupAt).toBeNull();
  });

  it('leaves current-version data unchanged', () => {
    const raw = fixture('backup-v1.json');
    const data = migrateData(raw, CURRENT_SCHEMA_VERSION);
    expect(data.matches).toEqual(raw.matches);
    expect(data.goals).toEqual(raw.goals);
    expect(data).not.toHaveProperty('app');
  });

  it('chains migrations in order and carries unknown fields forward', () => {
    const steps: Migration[] = [
      { from: 0, to: 1, up: (d) => ({ ...d, step1: true }) },
      { from: 1, to: 2, up: (d) => ({ ...d, step2: (d as { step1?: boolean }).step1 === true }) },
    ];
    const out = migrateData({ matches: [], keepMe: 'x' }, 0, { migrations: steps, target: 2 }) as unknown as Record<string, unknown>;
    expect(out).toMatchObject({ step1: true, step2: true, keepMe: 'x' });
  });

  it('refuses data from a newer app version instead of guessing', () => {
    expect(() => migrateData({ matches: [] }, CURRENT_SCHEMA_VERSION + 1)).toThrow(MigrationError);
  });

  it('fails loudly when a migration step is missing', () => {
    expect(() => migrateData({ matches: [] }, 0, { migrations: [], target: 1 })).toThrow(/No migration from format 0/);
  });
});
