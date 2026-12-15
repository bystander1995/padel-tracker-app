import { freshDB, input, NOW } from '../../test/helpers';
import { readDataset } from '../dataset';
import { addMatch, clearAllData } from '../repo';
import { getSnapshot, listSnapshots, MAX_SNAPSHOTS, maybeDailySnapshot, restoreSnapshot, takeSnapshot } from '../snapshots';

const at = (iso: string) => new Date(iso);

describe('snapshots', () => {
  it('does not snapshot an empty database', async () => {
    const db = freshDB();
    expect(await takeSnapshot(db, 'manual', NOW)).toBeNull();
  });

  it('stores the full dataset with match count and skips identical consecutive snapshots', async () => {
    const db = freshDB();
    await addMatch(db, input(), NOW);
    const id = await takeSnapshot(db, 'manual', NOW);
    expect(id).not.toBeNull();
    expect(await takeSnapshot(db, 'manual', NOW)).toBeNull();
    const snap = await getSnapshot(db, id!);
    expect(snap).toMatchObject({ matchCount: 1, reason: 'manual', schemaVersion: 2 });
    expect(snap!.data.matches).toHaveLength(1);
  });

  it('keeps only the newest 30', async () => {
    const db = freshDB();
    for (let i = 0; i < MAX_SNAPSHOTS + 5; i++) {
      await addMatch(db, input({ date: '2026-01-01', hours: 1 + i * 0.25 }), NOW);
      await takeSnapshot(db, 'manual', new Date(NOW.getTime() + i * 1000));
    }
    const list = await listSnapshots(db);
    expect(list).toHaveLength(MAX_SNAPSHOTS);
    expect(list[0]!.matchCount).toBe(MAX_SNAPSHOTS + 5);
    expect(await db.snapshotData.count()).toBe(MAX_SNAPSHOTS);
  });

  it('takes one daily snapshot per calendar day', async () => {
    const db = freshDB();
    await addMatch(db, input(), NOW);
    expect(await maybeDailySnapshot(db, at('2026-12-15T08:00:00'))).not.toBeNull();
    await addMatch(db, input({ hours: 2 }), NOW);
    expect(await maybeDailySnapshot(db, at('2026-12-15T20:00:00'))).toBeNull();
    expect(await maybeDailySnapshot(db, at('2026-12-16T08:00:00'))).not.toBeNull();
  });

  it('restore brings data back after clear-all, and snapshots before restoring', async () => {
    const db = freshDB();
    await addMatch(db, input(), NOW);
    await addMatch(db, input({ hours: 2 }), NOW);
    await clearAllData(db, NOW);
    expect(await db.matches.count()).toBe(0);
    const clearSnap = (await listSnapshots(db)).find((s) => s.reason === 'clear')!;
    expect(clearSnap.matchCount).toBe(2);

    await addMatch(db, input({ hours: 3 }), NOW);
    await restoreSnapshot(db, clearSnap.id!, at('2026-12-15T13:00:00'));
    const ds = await readDataset(db);
    expect(ds.matches.map((m) => m.hours).sort()).toEqual([1.5, 2]);
    const reasons = (await listSnapshots(db)).map((s) => s.reason);
    expect(reasons).toContain('restore'); // the 1-match state was saved first
  });
});
