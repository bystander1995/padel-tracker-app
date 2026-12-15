import Papa from 'papaparse';
import { fixture, freshDB, input, match, NOW } from '../../test/helpers';
import { DEFAULT_META } from '../../domain/types';
import { backupFilenames, backupReminder, backupToJSON, buildBackup, matchesToCSV } from '../backup';
import { readDataset } from '../dataset';
import { commitCsv, commitJson, previewCsv, previewJson } from '../importer';
import { addMatch, clearAllData, setGoal, setProfile, softDeleteMatch } from '../repo';

async function seed() {
  const db = freshDB();
  await addMatch(db, input({ partner: 'Sam', notes: 'Comma, "quotes"\nand newline' }), NOW);
  await addMatch(db, input({ date: '2026-11-02', opponentRating: null, performanceRating: null, hours: 1.25 }), NOW);
  const d = await addMatch(db, input({ date: '2026-10-02', setsWon: 1 }), NOW);
  await softDeleteMatch(db, d.id, NOW);
  await setGoal(db, '2026-12', 12, NOW);
  await setProfile(db, { weightKg: 81.5 });
  return db;
}

const strip = ({ meta: _m, ...rest }: Awaited<ReturnType<typeof readDataset>>) => ({
  ...rest,
  matches: [...rest.matches].sort((a, b) => a.id.localeCompare(b.id)),
});

describe('export / import round trip', () => {
  it('JSON export → replace import reproduces identical data', async () => {
    const db = await seed();
    const before = await readDataset(db);
    const json = backupToJSON(await buildBackup(db, NOW));

    await clearAllData(db, NOW);
    const preview = await previewJson(db, json);
    expect(preview.replaceCount).toBe(2);
    await commitJson(db, preview, 'replace', NOW);

    expect(strip(await readDataset(db))).toEqual(strip(before));
  });

  it('JSON import into a fresh database (new phone)', async () => {
    const src = await seed();
    const json = backupToJSON(await buildBackup(src, NOW));
    const db = freshDB();
    await commitJson(db, await previewJson(db, json), 'replace', NOW);
    expect(strip(await readDataset(db))).toEqual(strip(await readDataset(src)));
  });

  it('JSON merge adds only new matches and keeps local goals', async () => {
    const db = await seed();
    const json = backupToJSON(await buildBackup(db, NOW));
    await setGoal(db, '2026-12', 20, NOW);
    await addMatch(db, input({ date: '2026-09-09' }), NOW);
    const preview = await previewJson(db, json);
    expect(preview.toAdd).toHaveLength(0);
    expect(preview.duplicates).toHaveLength(3);
    await commitJson(db, preview, 'merge', NOW);
    expect(await db.matches.count()).toBe(4);
    expect((await db.goals.get('2026-12'))!.hours).toBe(20);
  });

  it('imports a v1 backup through migrations', async () => {
    const db = freshDB();
    const p = await previewJson(db, fixture('backup-v1.json'));
    expect(p.sourceSchemaVersion).toBe(1);
    expect(p.toAdd).toHaveLength(3);
    await commitJson(db, p, 'merge', NOW);
    expect(await db.matches.count()).toBe(3);
  });

  it('CSV export → CSV import reproduces the same matches', async () => {
    const db = await seed();
    const before = (await db.matches.toArray()).filter((m) => !m.deletedAt);
    const csv = matchesToCSV(await db.matches.toArray());
    expect(Papa.parse(csv, { header: true }).data).toHaveLength(2);

    const fresh = freshDB();
    const p = await previewCsv(fresh, csv, NOW);
    expect(p.invalid).toEqual([]);
    expect(p.toAdd).toHaveLength(2);
    await commitCsv(fresh, p, NOW);
    const after = await fresh.matches.toArray();
    const key = (m: (typeof after)[number]) =>
      [m.date, m.setsPlayed, m.setsWon, m.hours, m.opponentRating, m.performanceRating, m.partner ?? '', m.notes ?? ''].join('|');
    expect(after.map(key).sort()).toEqual(before.map(key).sort());
  });

  it('rejects files that are not backups', async () => {
    const db = freshDB();
    await expect(previewJson(db, 'nope')).rejects.toThrow('not valid JSON');
    await expect(previewJson(db, '{"foo":1}')).rejects.toThrow('not a Padel Performance backup');
  });

  it('filenames include the date', () => {
    expect(backupFilenames(NOW)).toEqual({ json: 'padel-backup-2026-12-15.json', csv: 'padel-matches-2026-12-15.csv' });
  });
});

describe('backup reminder', () => {
  const now = new Date('2026-12-15T12:00:00Z');
  it('not due with no matches', () => {
    expect(backupReminder([], DEFAULT_META, now).due).toBe(false);
  });
  it('due after 14 days', () => {
    const ms = [match({ createdAt: '2026-11-01T00:00:00Z' })];
    expect(backupReminder(ms, { ...DEFAULT_META, lastBackupAt: '2026-12-02T12:00:00Z' }, now).due).toBe(false);
    expect(backupReminder(ms, { ...DEFAULT_META, lastBackupAt: '2026-11-30T12:00:00Z' }, now).due).toBe(true);
  });
  it('due after 10 new matches', () => {
    const last = '2026-12-10T00:00:00Z';
    const ms = Array.from({ length: 10 }, () => match({ createdAt: '2026-12-12T00:00:00Z' }));
    expect(backupReminder(ms.slice(0, 9), { ...DEFAULT_META, lastBackupAt: last }, now).due).toBe(false);
    expect(backupReminder(ms, { ...DEFAULT_META, lastBackupAt: last }, now)).toMatchObject({ due: true, newMatches: 10 });
  });
  it('never backed up: counts from install', () => {
    const ms = [match({ createdAt: '2026-12-14T00:00:00Z' })];
    expect(backupReminder(ms, { lastBackupAt: null, installedAt: '2026-12-10T00:00:00Z' }, now).due).toBe(false);
    expect(backupReminder(ms, { lastBackupAt: null, installedAt: '2026-11-10T00:00:00Z' }, now).due).toBe(true);
  });
});
