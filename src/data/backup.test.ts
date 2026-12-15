import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import Papa from 'papaparse';
import { input, makeStore } from '../test/helpers';
import { commitImport, exportBackup, ImportError, matchesToCsv, parseBackupJson, planJsonImport } from './backup';
import { planCsvImport } from './csvImport';

const fixture = (name: string) => readFileSync(resolve(__dirname, '../../fixtures', name), 'utf8');

async function seed(store: Awaited<ReturnType<typeof makeStore>>['store']) {
  const a = await store.addMatch(input({ partner: 'Sam', notes: 'Line 1\nLine "2", with comma' }));
  await store.addMatch(input({ date: '2026-12-03', setsPlayed: 2, setsWon: 1, opponentRating: null, performanceRating: null }));
  const c = await store.addMatch(input({ date: '2026-12-05', setsWon: 0, opponentRating: 6.5, performanceRating: 3 }));
  await store.deleteMatch(c.id);
  await store.setGoal('2026-12', 12);
  await store.setWeightKg(78);
  await store.updateSettings({ weightUnit: 'lb' });
  return { a };
}

describe('export', () => {
  it('produces dated filenames, records lastBackupAt and includes everything', async () => {
    const { store } = makeStore();
    await seed(store);
    const out = await exportBackup(store);
    expect(out.jsonName).toBe('padel-performance-backup-2026-12-15.json');
    expect(out.csvName).toBe('padel-performance-matches-2026-12-15.csv');
    const json = JSON.parse(out.json);
    expect(json).toMatchObject({ app: 'padel-performance', schemaVersion: 1, lastBackupAt: '2026-12-15T12:00:00.000Z' });
    expect(json.matches).toHaveLength(3); // soft-deleted matches are kept in backups
    expect(json.goals).toHaveLength(1);
    expect(json.profile.weightKg).toBe(78);
    expect(json.settings.weightUnit).toBe('lb');
    expect(await store.getLastBackupAt()).toBe('2026-12-15T12:00:00.000Z');
  });

  it('CSV has active matches only, with blanks for missing ratings', async () => {
    const { store } = makeStore();
    await seed(store);
    const rows = Papa.parse<string[]>(matchesToCsv(await store.allMatches())).data;
    expect(rows[0]).toEqual(['Date', 'Sets Played', 'Sets Won', 'Sets Lost', 'Result', 'Hours', 'Opponent Rating', 'Personal Rating', 'Partner', 'Notes']);
    expect(rows).toHaveLength(3);
    expect(rows[1]).toEqual(['2026-12-01', '3', '2', '1', 'Win', '1.5', '4', '7', 'Sam', 'Line 1\nLine "2", with comma']);
    expect(rows[2]).toEqual(['2026-12-03', '2', '1', '1', 'Draw', '1.5', '', '', '', '']);
  });
});

describe('round trips', () => {
  it('export then replace-import into an empty app reproduces identical data', async () => {
    const src = makeStore();
    await seed(src.store);
    const { json } = await exportBackup(src.store);
    const before = await src.store.readAll();

    const dst = makeStore('2026-12-20T08:00:00.000Z');
    const plan = await planJsonImport(dst.store, json, 'replace');
    expect(plan.invalid).toEqual([]);
    await commitImport(dst.store, plan);
    expect(await dst.store.readAll()).toEqual(before);

    // And exporting again gives the same file apart from the export time.
    const again = JSON.parse((await exportBackup(dst.store)).json);
    const first = JSON.parse(json);
    for (const k of ['exportedAt', 'lastBackupAt']) {
      delete again[k];
      delete first[k];
    }
    expect(again).toEqual(first);
  });

  it('export CSV then import CSV reproduces the same matches', async () => {
    const src = makeStore();
    await seed(src.store);
    const csv = matchesToCsv(await src.store.allMatches());
    const dst = makeStore();
    const plan = await planCsvImport(dst.store, csv);
    expect(plan.invalid).toEqual([]);
    await commitImport(dst.store, plan);
    const strip = (ms: Awaited<ReturnType<typeof src.store.activeMatches>>) =>
      ms.map(({ date, setsPlayed, setsWon, hours, opponentRating, performanceRating, partner, notes }) => ({
        date, setsPlayed, setsWon, hours, opponentRating, performanceRating, partner, notes,
      }));
    expect(strip(await dst.store.activeMatches())).toEqual(strip(await src.store.activeMatches()));
  });
});

describe('JSON import', () => {
  it('merge adds new matches, skips duplicates, keeps existing data, snapshots first', async () => {
    const { store } = makeStore();
    await store.addMatch(input({ date: '2026-11-03', hours: 1.5, setsPlayed: 3, setsWon: 2, opponentRating: 4 })); // same key as m1
    await store.setGoal('2026-12', 20);
    const plan = await planJsonImport(store, fixture('backup-v1.json'), 'merge');
    expect(plan.toAdd.map((m) => m.id)).toEqual(['m2']);
    expect(plan.duplicates).toHaveLength(1);
    expect(plan.goalsToAdd).toHaveLength(0); // existing December target is kept
    await commitImport(store, plan);
    expect(await store.activeMatches()).toHaveLength(2);
    expect((await store.getGoals())[0]!.hours).toBe(20);
    expect((await store.listSnapshots())[0]).toMatchObject({ reason: 'before-import', matchCount: 1 });
  });

  it('merging the same file twice adds nothing the second time', async () => {
    const { store } = makeStore();
    const text = fixture('backup-v1.json');
    await commitImport(store, await planJsonImport(store, text, 'merge'));
    const second = await planJsonImport(store, text, 'merge');
    expect(second.toAdd).toHaveLength(0);
    expect(second.duplicates).toHaveLength(2);
  });

  it('replace reports how many matches will be replaced and snapshots first', async () => {
    const { store } = makeStore();
    await store.addMatch(input());
    const plan = await planJsonImport(store, fixture('backup-v1.json'), 'replace');
    expect(plan.replacingCount).toBe(1);
    await commitImport(store, plan);
    expect((await store.activeMatches()).map((m) => m.id)).toEqual(['m1', 'm2']);
    const [snap] = await store.listSnapshots();
    expect(snap).toMatchObject({ reason: 'before-import', matchCount: 1 });
  });

  it('imports and migrates an unversioned backup', async () => {
    const { store } = makeStore();
    const plan = await planJsonImport(store, fixture('backup-v0-unversioned.json'), 'merge');
    expect(plan.toAdd).toHaveLength(3);
    expect(plan.invalid).toEqual([]);
  });

  it('skips invalid matches with a reason', async () => {
    const { store } = makeStore();
    const data = JSON.parse(fixture('backup-v1.json'));
    data.matches[0].setsWon = 9;
    data.matches[1].date = '2099-01-01';
    const plan = await planJsonImport(store, JSON.stringify(data), 'merge');
    expect(plan.toAdd).toHaveLength(0);
    expect(plan.invalid.map((r) => r.reason)).toEqual(['Sets won cannot exceed sets played', 'Date is in the future']);
  });

  it('rejects files that are not backups', () => {
    expect(() => parseBackupJson('nope')).toThrow(ImportError);
    expect(() => parseBackupJson('{"foo":1}')).toThrow(/no matches list/);
    expect(() => parseBackupJson('{"app":"other","matches":[]}')).toThrow(/different app/);
    expect(() => parseBackupJson('{"app":"padel-performance","schemaVersion":99,"matches":[]}')).toThrow(/newer version/);
  });
});
