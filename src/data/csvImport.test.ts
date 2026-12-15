import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { input, makeStore } from '../test/helpers';
import { commitImport } from './backup';
import { fieldForHeader, parseHours, parseMatchesCsv, planCsvImport } from './csvImport';

const sample = readFileSync(resolve(__dirname, '../../fixtures/sample-import.csv'), 'utf8');
const TODAY = '2026-12-15';

describe('header detection', () => {
  it.each([
    ['Date', 'date'], ['Match date', 'date'], ['Hours', 'hours'], ['Hours played', 'hours'], ['Hrs', 'hours'],
    ['Sets Played', 'setsPlayed'], ['Sets', 'setsPlayed'], ['Sets Won', 'setsWon'], ['Sets lost', 'setsLost'],
    ['Avg Opponent', 'opponent'], ['Opponent rating', 'opponent'], ['Avg Personal', 'personal'], ['Performance', 'personal'],
    ['Partner', 'partner'], ['Notes', 'notes'], ['Result', null],
  ])('%s → %s', (h, f) => expect(fieldForHeader(h)).toBe(f));
});

describe('parseHours', () => {
  it('reads decimals, decimal commas and h:mm', () => {
    expect(parseHours('1.5')).toBe(1.5);
    expect(parseHours('1,25')).toBe(1.25);
    expect(parseHours('1:30')).toBe(1.5);
    expect(parseHours('2h')).toBe(2);
    expect(parseHours('')).toBeNull();
  });
});

describe('sample CSV', () => {
  it('parses UK dates and gives a reason for every skipped row', () => {
    const { rows, ignoredColumns } = parseMatchesCsv(sample, TODAY);
    expect(ignoredColumns).toEqual(['Result']);
    expect(rows[0]!.input).toMatchObject({ date: '2026-11-02', hours: 1.5, setsPlayed: 3, setsWon: 2, opponentRating: 4, performanceRating: 7, partner: 'Sam', notes: 'Good serve' });
    expect(rows[1]!.input).toMatchObject({ date: '2026-11-05', performanceRating: null });
    expect(rows[2]!.input!.date).toBe('2026-11-09');
    expect(rows[5]!.input).toMatchObject({ date: '2026-11-20', hours: 1.5, notes: 'Quick, easy' });
    const reasons = Object.fromEntries(rows.filter((r) => r.errors.length).map((r) => [r.row, r.errors.join('; ')]));
    expect(reasons).toEqual({
      7: 'Opponent rating is 0 (use a blank cell for "no rating")',
      8: 'Unreadable date "31/11/2026" (use DD/MM/YYYY)',
      9: 'Date is in the future',
      10: 'Sets won cannot exceed sets played',
      11: 'Hours must be positive',
    });
  });

  it('plans counts: new, duplicates skipped, invalid skipped', async () => {
    const { store } = makeStore();
    await store.addMatch(input({ date: '2026-11-02', hours: 1.5, setsPlayed: 3, setsWon: 2, opponentRating: 4 }));
    const plan = await planCsvImport(store, sample);
    expect(plan.toAdd).toHaveLength(4);
    expect(plan.duplicates.map((d) => d.row)).toEqual([1, 5]); // existing match, and a repeat inside the file
    expect(plan.invalid).toHaveLength(5);
    await commitImport(store, plan);
    expect(await store.activeMatches()).toHaveLength(5);
    expect((await store.listSnapshots())[0]!.reason).toBe('before-import');
  });

  it('accepts pasted tab-separated rows and derives sets played from sets lost', () => {
    const pasted = 'Date\tHours\tSets won\tSets lost\tAvg opponent\n14/12/2026\t1.5\t2\t1\t\n';
    const { rows } = parseMatchesCsv(pasted, TODAY);
    expect(rows[0]!.input).toMatchObject({ date: '2026-12-14', setsPlayed: 3, setsWon: 2, opponentRating: null });
  });

  it('warns but keeps ratings that are off-step (for example sheet averages)', () => {
    const { rows } = parseMatchesCsv('Date,Hours,Sets played,Sets won,Avg opponent,Avg personal\n01/12/2026,1,2,1,4.25,6.5\n', TODAY);
    expect(rows[0]!.input).toMatchObject({ opponentRating: 4.25, performanceRating: 6.5 });
    expect(rows[0]!.warnings).toHaveLength(2);
  });

  it('explains a missing header row', () => {
    expect(() => parseMatchesCsv('01/12/2026,1,2,1', TODAY)).toThrow(/header row/);
  });
});
