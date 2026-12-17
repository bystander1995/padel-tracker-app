import Dexie, { type Table } from 'dexie';
import type { AnalysisJson } from './analysis';
import { REAL_DB_NAME } from '../flavour';

/** One imported analysis.json, attached to a match. Re-importing keeps the old one (marked superseded). */
export interface VideoAnalysis {
  id: string;
  matchId: string | null;
  importedAt: string;
  updatedAt: string;
  sourceFileName: string;
  /** Player ids (1-4) chosen in the app. */
  meId: number | null;
  partnerId: number | null;
  rightHanded: Record<string, boolean>;
  supersededBy: string | null;
  deletedAt: string | null;
  data: AnalysisJson;
  schemaVersion: 1;
}

export type PointOutcome = 'won' | 'lost';
export type PointEnding = 'winner' | 'forced' | 'unforced';

/** Your own tags for one point (rally) of an analysis. */
export interface PointTag {
  id: string; // `${analysisId}:${rallyIndex}`
  analysisId: string;
  rallyIndex: number;
  start: number;
  end: number;
  outcome: PointOutcome | null;
  ending: PointEnding | null;
  /** Who played the last shot (player id 1-4), if you changed the detected one. */
  lastShotBy: number | null;
  /** Starred for a highlight clip. Missing on tags saved before stars existed (= not starred). */
  starred?: boolean;
  updatedAt: string;
}

/**
 * Video data lives in its OWN IndexedDB database, next to the match database but separate from it.
 * The match database's schema is untouched, so there's nothing to migrate and nothing that can
 * damage match records. Deleting this database removes only video data.
 */
export class VideoDB extends Dexie {
  analyses!: Table<VideoAnalysis, string>;
  tags!: Table<PointTag, string>;

  constructor(name: string) {
    if (name === REAL_DB_NAME) throw new Error('The video database must not share a name with the match database.');
    super(name);
    this.version(1).stores({
      analyses: 'id, matchId, importedAt',
      tags: 'id, analysisId',
    });
  }
}

export const videoDbName = (matchDbName: string) => `${matchDbName}-video`;
