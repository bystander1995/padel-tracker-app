import { validateMatch } from '../domain/match';
import { CURRENT_SCHEMA_VERSION } from '../domain/types';
import { DAY, input, makeStore } from '../test/helpers';
import { MAX_SNAPSHOTS, ValidationError } from './store';

describe('Store: matches', () => {
  it('adds a match with timestamps and schemaVersion', async () => {
    const { store } = makeStore();
    const m = await store.addMatch(input({ partner: '  Sam  ', notes: '' }));
    expect(m).toMatchObject({ partner: 'Sam', deletedAt: null, schemaVersion: CURRENT_SCHEMA_VERSION, createdAt: '2026-12-15T12:00:00.000Z' });
    expect(m).not.toHaveProperty('notes');
    expect(await store.activeMatches()).toHaveLength(1);
  });

  it('rejects invalid matches and writes nothing', async () => {
    const { store } = makeStore();
    await expect(store.addMatch(input({ setsWon: 5 }))).rejects.toBeInstanceOf(ValidationError);
    await expect(store.addMatch(input({ date: '2026-12-16' }))).rejects.toThrow('future');
    expect(await store.allMatches()).toHaveLength(0);
  });

  it('keeps null ratings as null', async () => {
    const { store } = makeStore();
    const m = await store.addMatch(input({ opponentRating: null, performanceRating: null }));
    expect((await store.db.matches.get(m.id))).toMatchObject({ opponentRating: null, performanceRating: null });
  });

  it('updates a match, bumping updatedAt and allowing optional fields to be cleared', async () => {
    const { store, advance } = makeStore();
    const m = await store.addMatch(input({ partner: 'Sam' }));
    advance(60_000);
    const u = await store.updateMatch(m.id, input({ setsWon: 1 }));
    expect(u.setsWon).toBe(1);
    expect(u).not.toHaveProperty('partner');
    expect(u.createdAt).toBe(m.createdAt);
    expect(u.updatedAt > m.updatedAt).toBe(true);
  });
});

describe('Store: soft delete and restore', () => {
  it('never hard-deletes; restore brings the match back', async () => {
    const { store } = makeStore();
    const m = await store.addMatch(input());
    await store.deleteMatch(m.id);
    expect(await store.activeMatches()).toHaveLength(0);
    expect(await store.allMatches()).toHaveLength(1);
    expect((await store.recentlyDeleted()).map((x) => x.id)).toEqual([m.id]);
    await store.restoreMatch(m.id);
    expect(await store.activeMatches()).toHaveLength(1);
    expect(await store.recentlyDeleted()).toHaveLength(0);
  });

  it('shows deleted matches in Recently deleted for 30 days, but keeps the record after that', async () => {
    const { store, advance } = makeStore();
    const m = await store.addMatch(input());
    await store.deleteMatch(m.id);
    advance(29 * DAY);
    expect(await store.recentlyDeleted()).toHaveLength(1);
    advance(2 * DAY);
    expect(await store.recentlyDeleted()).toHaveLength(0);
    expect(await store.db.matches.get(m.id)).toBeDefined();
  });

  it('snapshots before deleting, once per burst of deletes', async () => {
    const { store, advance } = makeStore();
    const a = await store.addMatch(input());
    const b = await store.addMatch(input({ date: '2026-12-02' }));
    await store.deleteMatch(a.id);
    await store.deleteMatch(b.id);
    let snaps = await store.listSnapshots();
    expect(snaps).toHaveLength(1);
    expect(snaps[0]).toMatchObject({ reason: 'before-delete', matchCount: 2 });
    await store.restoreMatch(a.id);
    advance(11 * 60_000);
    await store.deleteMatch(a.id);
    snaps = await store.listSnapshots();
    expect(snaps).toHaveLength(2);
  });
});

describe('Store: snapshots', () => {
  it('takes one daily snapshot per day, only when there is data and it has changed', async () => {
    const { store, advance } = makeStore();
    await store.open();
    expect(await store.listSnapshots()).toHaveLength(0); // nothing to protect yet
    await store.addMatch(input());
    expect(await store.dailySnapshot()).toBe(false); // already ran today
    advance(DAY);
    expect(await store.dailySnapshot()).toBe(true);
    advance(DAY);
    expect(await store.dailySnapshot()).toBe(false); // unchanged since yesterday
    await store.addMatch(input({ date: '2026-12-02' }));
    advance(DAY);
    expect(await store.dailySnapshot()).toBe(true);
    const snaps = await store.listSnapshots();
    expect(snaps.map((s) => s.matchCount)).toEqual([2, 1]);
  });

  it('keeps only the last 30 snapshots', async () => {
    const { store, advance } = makeStore();
    await store.addMatch(input());
    for (let i = 0; i < MAX_SNAPSHOTS + 5; i++) {
      advance(1000);
      await store.takeSnapshot('manual');
    }
    const snaps = await store.listSnapshots();
    expect(snaps).toHaveLength(MAX_SNAPSHOTS);
    expect(snaps[0]!.id).toBeGreaterThan(snaps[snaps.length - 1]!.id!);
  });

  it('restores a snapshot, snapshotting the current state first', async () => {
    const { store } = makeStore();
    await store.addMatch(input());
    await store.setWeightKg(80);
    const snap = await store.takeSnapshot('manual');
    await store.addMatch(input({ date: '2026-12-02' }));
    await store.setWeightKg(75);
    await store.restoreSnapshot(snap.id!);
    expect(await store.activeMatches()).toHaveLength(1);
    expect((await store.getProfile()).weightKg).toBe(80);
    const [latest] = await store.listSnapshots();
    expect(latest).toMatchObject({ reason: 'before-restore', matchCount: 2 });
  });

  it('clear all snapshots first and can be undone', async () => {
    const { store } = makeStore();
    await store.addMatch(input());
    await store.setGoal('2026-12', 10);
    await store.clearAll();
    expect(await store.allMatches()).toHaveLength(0);
    expect(await store.getGoals()).toHaveLength(0);
    const [snap] = await store.listSnapshots();
    expect(snap).toMatchObject({ reason: 'before-clear', matchCount: 1 });
    await store.restoreSnapshot(snap!.id!);
    expect(await store.allMatches()).toHaveLength(1);
    expect(await store.getGoals()).toHaveLength(1);
  });
});

describe('Store: migration on open', () => {
  it('migrates unversioned stored records, after a snapshot of the original data', async () => {
    const { store, db } = makeStore();
    await db.open();
    // Simulate data written before versioning existed.
    await db.matches.add({ id: 'old', date: '04/12/2026', setsPlayed: 2, setsWon: 2, hours: 1, opponentRating: 0, performanceRating: 8 } as never);
    const report = await store.open();
    expect(report.migratedFrom).toBe(0);
    const [m] = await store.allMatches();
    expect(m).toMatchObject({ id: 'old', date: '2026-12-04', opponentRating: null, performanceRating: 8, deletedAt: null, schemaVersion: 1 });
    const snaps = await store.listSnapshots();
    const pre = snaps.find((s) => s.reason === 'before-migration');
    expect(pre).toMatchObject({ schemaVersion: 0, matchCount: 1 });
    // The pre-migration snapshot holds the untouched original.
    const raw = await db.snapshots.get(pre!.id!);
    expect(raw!.data.matches[0]).toMatchObject({ date: '04/12/2026', opponentRating: 0 });
    // Opening again does not migrate twice.
    expect((await store.open()).migratedFrom).toBeNull();
  });

  it('does not touch data written by a newer app version', async () => {
    const { store, db } = makeStore();
    await db.open();
    await db.meta.put({ key: 'dataVersion', value: CURRENT_SCHEMA_VERSION + 1 });
    const report = await store.open();
    expect(report.newerDataVersion).toBe(CURRENT_SCHEMA_VERSION + 1);
  });
});

describe('Store: goals and profile', () => {
  it('allows targets for current and future months only', async () => {
    const { store } = makeStore();
    await store.setGoal('2026-12', 12);
    await store.setGoal('2027-01', 15);
    await expect(store.setGoal('2026-11', 10)).rejects.toThrow('past');
    expect((await store.getGoals()).map((g) => g.month)).toEqual(['2026-12', '2027-01']);
    await store.setGoal('2027-01', null);
    expect(await store.getGoals()).toHaveLength(1);
  });

  it('stores weight in kg, nullable', async () => {
    const { store } = makeStore();
    expect((await store.getProfile()).weightKg).toBeNull();
    await store.setWeightKg(81.25);
    expect((await store.getProfile()).weightKg).toBe(81.3);
    await expect(store.setWeightKg(5)).rejects.toBeInstanceOf(ValidationError);
  });
});

describe('Store: demo data', () => {
  it('loads demo matches alongside real ones and removes only the demo ones', async () => {
    const { store } = makeStore();
    const real = await store.addMatch(input());
    const added = await store.loadDemo();
    expect(added).toBeGreaterThan(30);
    expect(await store.loadDemo()).toBe(0); // not twice
    expect(await store.hasDemo()).toBe(true);
    const demo = (await store.activeMatches()).filter((m) => m.id !== real.id);
    expect(demo.every((m) => validateMatch(m, { today: store.today(), strictSteps: true }).length === 0)).toBe(true);
    expect(demo.some((m) => m.performanceRating === null)).toBe(true);
    expect(demo.some((m) => m.setsWon * 2 === m.setsPlayed)).toBe(true); // has draws
    expect(await store.removeDemo()).toBe(added);
    expect((await store.allMatches()).map((m) => m.id)).toEqual([real.id]);
  });
});
