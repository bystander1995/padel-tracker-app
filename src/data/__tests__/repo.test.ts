import { freshDB, input, NOW } from '../../test/helpers';
import { overview } from '../../domain/stats';
import { addMatch, recentlyDeleted, restoreMatch, setGoal, softDeleteMatch, updateMatch, ValidationError } from '../repo';
import { listSnapshots } from '../snapshots';

describe('match repository', () => {
  it('validates on add', async () => {
    const db = freshDB();
    await expect(addMatch(db, input({ setsWon: 5 }), NOW)).rejects.toBeInstanceOf(ValidationError);
    await expect(addMatch(db, input({ date: '2026-12-16' }), NOW)).rejects.toBeInstanceOf(ValidationError);
  });

  it('stores 0 ratings as null and trims text', async () => {
    const db = freshDB();
    const m = await addMatch(db, input({ opponentRating: 0, performanceRating: null, partner: '  ', notes: ' hi ' }), NOW);
    expect(m).toMatchObject({ opponentRating: null, performanceRating: null, notes: 'hi' });
    expect(m).not.toHaveProperty('partner');
  });

  it('soft deletes (row kept), snapshots first, and can be restored', async () => {
    const db = freshDB();
    const m = await addMatch(db, input(), NOW);
    await softDeleteMatch(db, m.id, NOW);
    expect(await db.matches.count()).toBe(1);
    expect((await db.matches.get(m.id))!.deletedAt).toBe(NOW.toISOString());
    expect(overview(await db.matches.toArray()).record.total).toBe(0);
    expect((await listSnapshots(db))[0]).toMatchObject({ reason: 'delete', matchCount: 1 });

    expect(await recentlyDeleted(db, NOW)).toHaveLength(1);
    expect(await recentlyDeleted(db, new Date(NOW.getTime() + 31 * 86_400_000))).toHaveLength(0);
    // still physically present after the window
    expect(await db.matches.count()).toBe(1);

    await restoreMatch(db, m.id, NOW);
    expect((await db.matches.get(m.id))!.deletedAt).toBeNull();
  });

  it('updates a match and can clear optional fields', async () => {
    const db = freshDB();
    const m = await addMatch(db, input({ partner: 'Sam' }), NOW);
    const later = new Date(NOW.getTime() + 1000);
    const u = await updateMatch(db, m.id, input({ setsWon: 1 }), later);
    expect(u).toMatchObject({ setsWon: 1, createdAt: m.createdAt, updatedAt: later.toISOString() });
    expect(u).not.toHaveProperty('partner');
  });

  it('goals are read-only for past months', async () => {
    const db = freshDB();
    await setGoal(db, '2026-12', 10, NOW);
    await setGoal(db, '2027-02', 8, NOW);
    await expect(setGoal(db, '2026-11', 5, NOW)).rejects.toThrow();
    expect(await db.goals.count()).toBe(2);
  });
});
