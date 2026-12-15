import { SCHEMA_VERSION } from '../../domain/types';
import { fixture, freshDB } from '../../test/helpers';
import { boot } from '../boot';
import { readDataset } from '../dataset';
import { migrateDataset, MigrationError } from '../migrations';
import { listSnapshots } from '../snapshots';

describe('migrations', () => {
  it('migrates the v1 fixture to the current schema without losing matches', () => {
    const ds = migrateDataset(JSON.parse(fixture('backup-v1.json')));
    expect(ds.schemaVersion).toBe(SCHEMA_VERSION);
    expect(ds.matches).toHaveLength(3);
    expect(ds.matches[0]).toMatchObject({ id: 'a1', opponentRating: 4.5, performanceRating: 7, partner: 'Sam', deletedAt: null });
    // 0 meant "no rating" in v1 → null now
    expect(ds.matches[1]).toMatchObject({ opponentRating: null, performanceRating: null });
    expect(ds.matches[1]!.updatedAt).toBe(ds.matches[1]!.createdAt);
    expect(ds.matches[2]).not.toHaveProperty('opponent');
    expect(ds.profile.weightKg).toBe(78);
    expect(ds.meta.lastBackupAt).toBe('2025-01-20T10:00:00.000Z');
    expect(ds.goals).toEqual([{ month: '2025-01', hours: 12 }]);
  });

  it('leaves current-version data unchanged', () => {
    const raw = JSON.parse(fixture('backup-v2.json'));
    const ds = migrateDataset(raw);
    expect(ds.matches).toEqual(raw.matches);
    expect(ds.profile).toEqual(raw.profile);
  });

  it('refuses data from a newer app version and data without a version', () => {
    expect(() => migrateDataset({ schemaVersion: SCHEMA_VERSION + 1, matches: [] })).toThrow(MigrationError);
    expect(() => migrateDataset({ matches: [] })).toThrow(MigrationError);
  });

  it('migrates v1 data stored in IndexedDB on boot, snapshotting the old data first', async () => {
    const db = freshDB();
    const v1 = JSON.parse(fixture('backup-v1.json'));
    await db.open();
    await db.matches.bulkPut(v1.matches);
    await db.kv.put({ key: 'schemaVersion', value: 1 });

    const res = await boot(db, new Date('2025-02-01T10:00:00Z'));
    expect(res.migratedFrom).toBe(1);

    const ds = await readDataset(db);
    expect(ds.schemaVersion).toBe(SCHEMA_VERSION);
    expect(ds.matches.find((m) => m.id === 'a2')).toMatchObject({ opponentRating: null, performanceRating: null });

    const snaps = await listSnapshots(db);
    const mig = snaps.find((s) => s.reason === 'migration')!;
    expect(mig).toMatchObject({ schemaVersion: 1, matchCount: 3 });
    // running boot again is a no-op
    expect((await boot(db)).migratedFrom).toBeNull();
  });
});
