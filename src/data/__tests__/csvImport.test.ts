import { fixture, freshDB, input, NOW } from '../../test/helpers';
import { detectField, parseMatchesCsv } from '../csvImport';
import { commitCsv, previewCsv } from '../importer';
import { addMatch } from '../repo';
import { listSnapshots } from '../snapshots';

describe('header detection', () => {
  it.each([
    ['Date', 'date'],
    ['Hours', 'hours'],
    ['Sets Played', 'setsPlayed'],
    ['sets_won', 'setsWon'],
    ['Avg Opponent', 'opponentRating'],
    ['Opponent rating', 'opponentRating'],
    ['Avg Personal', 'performanceRating'],
    ['Performance', 'performanceRating'],
    ['Partner', 'partner'],
    ['Notes', 'notes'],
    ['Sets Lost', null],
  ])('%s → %s', (h, f) => expect(detectField(h)).toBe(f));
});

describe('sample CSV (Google Sheets export)', () => {
  const today = '2026-12-15';
  const res = parseMatchesCsv(fixture('sample-import.csv'), today);

  it('reads UK dates and blank ratings', () => {
    expect(res.headerDetected).toBe(true);
    const [r1, r2, r3, r4] = res.rows;
    expect(r1!.input).toMatchObject({ date: '2025-02-03', setsPlayed: 3, setsWon: 2, hours: 1.5, opponentRating: 4.5, performanceRating: 7, partner: 'Sam' });
    expect(r2!.input!.date).toBe('2025-02-13');
    expect(r3!.input!.date).toBe('2025-03-05');
    expect(r4!.input).toMatchObject({ opponentRating: null, performanceRating: null });
  });

  it('rounds off-step ratings with a warning', () => {
    const row = res.rows.find((r) => r.line === 7)!;
    expect(row.input!.opponentRating).toBe(4.5);
    expect(row.warnings[0]).toMatch(/rounded/);
  });

  it('rejects rating 0, future dates and impossible sets with reasons', () => {
    const bad = res.rows.filter((r) => !r.input);
    expect(bad.map((r) => r.line)).toEqual([8, 9, 10]);
    expect(bad[0]!.errors[0]).toMatch(/is 0/);
    expect(bad[1]!.errors).toContain('Date cannot be in the future');
    expect(bad[2]!.errors).toContain('Sets won cannot exceed sets played');
  });

  it('preview counts new / duplicate / invalid, and commit snapshots first', async () => {
    const db = freshDB();
    await addMatch(db, input({ date: '2025-02-13', hours: 1, setsPlayed: 2, setsWon: 0, opponentRating: 6 }), NOW);
    const p = await previewCsv(db, fixture('sample-import.csv'), NOW);
    expect(p.toAdd).toHaveLength(5);
    expect(p.duplicates.map((d) => d.line)).toEqual([3, 11]);
    expect(p.invalid).toHaveLength(3);

    await commitCsv(db, p, NOW);
    expect(await db.matches.count()).toBe(6);
    expect((await listSnapshots(db))[0]).toMatchObject({ reason: 'import', matchCount: 1 });
  });
});

describe('pasted rows', () => {
  it('accepts tab-separated rows with a header', () => {
    const r = parseMatchesCsv('Date\tSets played\tSets won\tHours\n01/12/2026\t3\t2\t1,5', '2026-12-15');
    expect(r.rows[0]!.input).toMatchObject({ date: '2026-12-01', hours: 1.5 });
  });
  it('falls back to the default column order without a header', () => {
    const r = parseMatchesCsv('01/12/2026\t3\t2\t1.5\t5\t7\tSam', '2026-12-15');
    expect(r.headerDetected).toBe(false);
    expect(r.rows[0]!.input).toMatchObject({ setsPlayed: 3, setsWon: 2, hours: 1.5, opponentRating: 5, performanceRating: 7, partner: 'Sam' });
  });
  it('never reads ambiguous dates as US', () => {
    const r = parseMatchesCsv('Date,Hours,Sets played,Sets won\n04/05/2025,1,2,1', '2026-12-15');
    expect(r.rows[0]!.input!.date).toBe('2025-05-04');
  });
});
