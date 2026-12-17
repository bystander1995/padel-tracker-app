import { readFileSync } from 'node:fs';
import { PadelDB } from '../data/db';
import { REAL_DB_NAME } from '../flavour';
import { AnalysisFileError, nextRallyStart, parseAnalysis, positionsAt, rallyAt } from './analysis';
import { VideoDB, videoDbName } from './db';
import { tagSummary, VideoStore } from './videoStore';

const SAMPLE = readFileSync('fixtures/video-analysis-sample.json', 'utf8');
let n = 0;
const makeStore = () => new VideoStore(new VideoDB(`video-test-${++n}`), () => new Date('2026-12-17T10:00:00Z'));

describe('analysis.json parsing', () => {
  it('reads the pipeline sample', () => {
    const a = parseAnalysis(SAMPLE);
    expect(a.players).toHaveLength(4);
    expect(a.rallies.length).toBeGreaterThan(0);
    expect(positionsAt(a, a.analysedRange.start)[0]).toEqual(expect.any(Array));
  });

  it('rejects other files with a clear message', () => {
    expect(() => parseAnalysis('nope')).toThrow(AnalysisFileError);
    expect(() => parseAnalysis('{"app":"padel-performance","matches":[]}')).toThrow('not a Court Log video analysis');
    expect(() => parseAnalysis(JSON.stringify({ ...JSON.parse(SAMPLE), schemaVersion: 99 }))).toThrow('newer');
  });

  it('finds rallies by time', () => {
    const r = [{ start: 3, end: 10, hits: [], source: 'audio' as const }, { start: 20, end: 30, hits: [], source: 'audio' as const }];
    expect(rallyAt(r, 5)).toBe(0);
    expect(rallyAt(r, 15)).toBe(-1);
    expect(nextRallyStart(r, 12)).toBe(20);
    expect(nextRallyStart(r, 25)).toBeNull();
  });
});

describe('VideoStore', () => {
  it('uses its own database, never the match database', () => {
    expect(() => new VideoDB(REAL_DB_NAME)).toThrow();
    expect(videoDbName('court-log-video-beta')).toBe('court-log-video-beta-video');
  });

  it('does not touch the match database', async () => {
    const matchDb = new PadelDB(`matches-${++n}`);
    await matchDb.open();
    const before = matchDb.tables.map((t) => t.name).sort();
    const vs = new VideoStore(new VideoDB(videoDbName(matchDb.name)));
    await vs.importAnalysis(SAMPLE, 'm1', 'analysis.json');
    expect(matchDb.verno).toBe(1);
    expect(matchDb.tables.map((t) => t.name).sort()).toEqual(before);
    expect(await matchDb.matches.count()).toBe(0);
  });

  it('imports, keeps old versions on re-import and carries tags over', async () => {
    const vs = makeStore();
    const a1 = await vs.importAnalysis(SAMPLE, 'm1', 'analysis.json');
    await vs.setPlayers(a1.id, 1, 2);
    await vs.tagPoint(a1, 0, { outcome: 'won', ending: 'winner' });
    const a2 = await vs.importAnalysis(SAMPLE, 'm1', 'analysis.json');
    expect((await vs.get(a1.id))?.supersededBy).toBe(a2.id);
    expect(await vs.db.analyses.count()).toBe(2);
    expect((await vs.list()).map((a) => a.id)).toEqual([a2.id]);
    expect(a2.meId).toBe(1);
    const tags = await vs.tags(a2.id);
    expect(tags).toHaveLength(1);
    expect(tags[0]).toMatchObject({ outcome: 'won', ending: 'winner' });
    expect(await vs.tags(a1.id)).toHaveLength(1); // the original tag is still there
  });

  it('soft deletes and restores', async () => {
    const vs = makeStore();
    const a = await vs.importAnalysis(SAMPLE, null, 'analysis.json');
    await vs.remove(a.id);
    expect(await vs.list()).toHaveLength(0);
    expect(await vs.db.analyses.count()).toBe(1);
    await vs.restore(a.id);
    expect(await vs.list()).toHaveLength(1);
  });

  it('refuses me and partner being the same player', async () => {
    const vs = makeStore();
    const a = await vs.importAnalysis(SAMPLE, null, 'analysis.json');
    await expect(vs.setPlayers(a.id, 2, 2)).rejects.toThrow();
  });

  it('tags points and summarises them', async () => {
    const vs = makeStore();
    const a = await vs.importAnalysis(SAMPLE, null, 'analysis.json');
    await vs.tagPoint(a, 0, { outcome: 'lost' });
    await vs.tagPoint(a, 0, { ending: 'unforced' });
    const t = await vs.tags(a.id);
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ outcome: 'lost', ending: 'unforced' });
    expect(tagSummary(t)).toMatchObject({ lost: 1, unforced: 1, tagged: 1 });
    await expect(vs.tagPoint(a, 99, { outcome: 'won' })).rejects.toThrow();
  });

  it('stars points, keeps other tags, and carries stars over on re-import', async () => {
    const vs = makeStore();
    const a = await vs.importAnalysis(SAMPLE, 'm1', 'analysis.json');
    await vs.tagPoint(a, 0, { outcome: 'won' });
    await vs.tagPoint(a, 0, { starred: true });
    expect((await vs.tags(a.id))[0]).toMatchObject({ outcome: 'won', starred: true });
    expect(tagSummary(await vs.tags(a.id)).starred).toBe(1);
    const a2 = await vs.importAnalysis(SAMPLE, 'm1', 'analysis.json');
    expect((await vs.tags(a2.id))[0]).toMatchObject({ outcome: 'won', starred: true });
    await vs.tagPoint(a2, 0, { starred: false });
    expect((await vs.tags(a2.id))[0]).toMatchObject({ outcome: 'won', starred: false });
  });

  it('backs up and merges without overwriting', async () => {
    const vs = makeStore();
    const a = await vs.importAnalysis(SAMPLE, 'm1', 'analysis.json');
    await vs.tagPoint(a, 0, { outcome: 'won' });
    const backup = JSON.stringify(await vs.exportBackup());
    const other = makeStore();
    expect(await other.importBackup(backup)).toEqual({ added: 1, skipped: 0 });
    expect(await other.importBackup(backup)).toEqual({ added: 0, skipped: 1 });
    expect(await other.tags(a.id)).toHaveLength(1);
  });
});
