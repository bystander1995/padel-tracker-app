import { describe, expect, it } from 'vitest';
import { outToSrc, ralliesVideoInfo, srcToOut, type RalliesSegment } from './ralliesVideo';
import type { AnalysisJson } from './analysis';

const segs: RalliesSegment[] = [
  { rally: 0, srcStart: 10, srcEnd: 20, outStart: 0, outEnd: 10 },
  { rally: 1, srcStart: 50, srcEnd: 55, outStart: 10, outEnd: 15 },
];

describe('rallies-only time map', () => {
  it('maps times inside points both ways', () => {
    expect(srcToOut(segs, 12)).toBe(2);
    expect(srcToOut(segs, 52)).toBe(12);
    expect(outToSrc(segs, 2)).toBe(12);
    expect(outToSrc(segs, 12)).toBe(52);
  });
  it('round-trips', () => {
    for (const t of [10, 15.5, 19.9, 50, 55]) expect(outToSrc(segs, srcToOut(segs, t))).toBeCloseTo(t);
  });
  it('sends dead time to the next point, and past the end to the end', () => {
    expect(srcToOut(segs, 0)).toBe(0);
    expect(srcToOut(segs, 30)).toBe(10);
    expect(srcToOut(segs, 99)).toBe(15);
    expect(outToSrc(segs, 99)).toBe(55);
  });
  it('reads the info from an analysis and ignores a missing or broken one', () => {
    const a = { ralliesVideo: { fileName: 'm_rallies_only.mp4', fingerprint: 'abc', segments: [...segs, { bad: 1 }] } } as unknown as AnalysisJson;
    expect(ralliesVideoInfo(a)?.segments).toHaveLength(2);
    expect(ralliesVideoInfo({} as AnalysisJson)).toBeNull();
    expect(ralliesVideoInfo({ ralliesVideo: null } as unknown as AnalysisJson)).toBeNull();
  });
});
