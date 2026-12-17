import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Match } from '../domain/types';
import { appDataFileName, buildAppData } from './appData';
import { parseAnalysis } from './analysis';
import type { PointTag, VideoAnalysis } from './db';

const data = parseAnalysis(readFileSync('fixtures/video-analysis-sample.json', 'utf8'));
const a: VideoAnalysis = {
  id: 'a1', matchId: 'm1', importedAt: '', updatedAt: '', sourceFileName: 'analysis.json', meId: 1, partnerId: 2,
  rightHanded: { '1': true }, supersededBy: null, deletedAt: null, data, schemaVersion: 1,
};
const r0 = data.rallies[0]!;

describe('app data file for the pipeline', () => {
  it('names the file after the video, like the pipeline does', () => {
    expect(appDataFileName('Saturday match.MP4')).toBe('Saturday match.courtlog-app.json');
    expect(appDataFileName('noext')).toBe('noext.courtlog-app.json');
  });

  it('holds who is who, the match, and every point with its tags and star', () => {
    const tags: PointTag[] = [{ id: 'a1:0', analysisId: 'a1', rallyIndex: 0, start: r0.start, end: r0.end, outcome: 'won', ending: 'winner', lastShotBy: 1, starred: true, updatedAt: '' }];
    const m = { id: 'm1', date: '2026-12-19', setsPlayed: 3, setsWon: 2, partner: 'Sam' } as Match;
    const f = buildAppData(a, tags, m, '2026-12-19T12:00:00Z');
    expect(f).toMatchObject({ app: 'court-log-video-app-data', version: 1, meId: 1, partnerId: 2, match: { date: '2026-12-19', setsWon: 2, partner: 'Sam' } });
    expect(f.video).toEqual({ fileName: data.video.fileName, fingerprint: data.video.fingerprint });
    expect(f.points).toHaveLength(data.rallies.length);
    expect(f.points[0]).toMatchObject({ rallyIndex: 0, outcome: 'won', ending: 'winner', starred: true });
    if (f.points[1]) expect(f.points[1]).toMatchObject({ outcome: null, starred: false });
  });

  it('works without a match', () => {
    expect(buildAppData(a, [], undefined).match).toBeNull();
  });
});
