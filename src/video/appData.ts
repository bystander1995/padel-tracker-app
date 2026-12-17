import type { Match } from '../domain/types';
import type { PointTag, VideoAnalysis } from './db';

export const APP_DATA_ID = 'court-log-video-app-data';

/** What the pipeline's second step reads: who's who, your tags and stars. Saved next to the video in Drive. */
export interface AppDataFile {
  app: typeof APP_DATA_ID;
  version: 1;
  savedAt: string;
  video: { fileName: string; fingerprint: string };
  meId: number | null;
  partnerId: number | null;
  rightHanded: Record<string, boolean>;
  match: { date: string; setsPlayed: number; setsWon: number; partner: string | null } | null;
  points: { rallyIndex: number; start: number; end: number; outcome: string | null; ending: string | null; lastShotBy: number | null; starred: boolean }[];
}

/** 'match.mp4' -> 'match.courtlog-app.json' (same rule as the pipeline). */
export function appDataFileName(videoFileName: string): string {
  const dot = videoFileName.lastIndexOf('.');
  const stem = dot > 0 ? videoFileName.slice(0, dot) : videoFileName;
  return `${stem}.courtlog-app.json`;
}

export function buildAppData(a: VideoAnalysis, tags: PointTag[], match: Match | undefined, now = new Date().toISOString()): AppDataFile {
  const byRally = new Map(tags.map((t) => [t.rallyIndex, t]));
  return {
    app: APP_DATA_ID,
    version: 1,
    savedAt: now,
    video: { fileName: a.data.video.fileName, fingerprint: a.data.video.fingerprint },
    meId: a.meId,
    partnerId: a.partnerId,
    rightHanded: a.rightHanded,
    match: match ? { date: match.date, setsPlayed: match.setsPlayed, setsWon: match.setsWon, partner: match.partner ?? null } : null,
    points: a.data.rallies.map((r, k) => {
      const t = byRally.get(k);
      return {
        rallyIndex: k, start: r.start, end: r.end,
        outcome: t?.outcome ?? null, ending: t?.ending ?? null, lastShotBy: t?.lastShotBy ?? null, starred: t?.starred ?? false,
      };
    }),
  };
}
