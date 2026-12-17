import type { AnalysisJson } from './analysis';

/** One point's piece of the rallies-only video: where it was in the original and where it is now. */
export interface RalliesSegment { rally?: number; srcStart: number; srcEnd: number; outStart: number; outEnd: number }
export interface RalliesVideoInfo { fileName: string; fingerprint: string; segments: RalliesSegment[] }

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** The rallies-only video details from an analysis, if the pipeline made one. */
export function ralliesVideoInfo(a: AnalysisJson): RalliesVideoInfo | null {
  const rv = a.ralliesVideo as Partial<RalliesVideoInfo> | null | undefined;
  if (!rv || typeof rv !== 'object' || typeof rv.fileName !== 'string' || !Array.isArray(rv.segments)) return null;
  const segments = rv.segments.filter((s): s is RalliesSegment =>
    !!s && isNum(s.srcStart) && isNum(s.srcEnd) && isNum(s.outStart) && isNum(s.outEnd));
  if (!segments.length) return null;
  return { fileName: rv.fileName, fingerprint: typeof rv.fingerprint === 'string' ? rv.fingerprint : '', segments };
}

/**
 * Original-video time -> rallies-only-video time. A time in the gap between points maps to the start
 * of the next point (or the end of the video after the last one).
 */
export function srcToOut(segs: RalliesSegment[], t: number): number {
  for (const s of segs) {
    if (t < s.srcStart) return s.outStart;
    if (t <= s.srcEnd) return s.outStart + (t - s.srcStart);
  }
  return segs.at(-1)?.outEnd ?? 0;
}

/** Rallies-only-video time -> original-video time. */
export function outToSrc(segs: RalliesSegment[], t: number): number {
  // A boundary (end of one point = start of the next in the new video) belongs to the next point.
  for (const [i, s] of segs.entries()) {
    if (t < s.outEnd || (i === segs.length - 1 && t <= s.outEnd)) return s.srcStart + Math.max(0, t - s.outStart);
  }
  const last = segs.at(-1);
  return last ? last.srcEnd : t;
}
