/** Types and validation for analysis.json files produced by the courtlog-video pipeline. */

export interface ZoneStats { netPct: number; transitionPct: number; backPct: number }
export interface PlayerStatsJson {
  observedSeconds: number;
  distanceMetres: number;
  averagePosition: { x: number; y: number } | null;
  zones: ZoneStats;
  nearSidePct: number;
}
export interface HeatmapJson { cellMetres: number; rows: number[][] }
export interface PlayerJson {
  id: number;
  name: string;
  role: 'me' | 'partner' | 'other';
  thumbnail: string | null;
  stats: PlayerStatsJson;
  heatmap: HeatmapJson;
  ralliesOnly?: { stats: PlayerStatsJson; heatmap: HeatmapJson };
  shots?: Record<string, number>;
}
export interface RallyJson { start: number; end: number; hits: number[]; source: 'audio' | 'movement' }
export interface ShotJson {
  t: number; player: number; side: 'near' | 'far'; type: string; confidence: number; firstOfRally: boolean; lastOfRally: boolean;
}
export interface AnalysisJson {
  app: 'court-log-video';
  schemaVersion: number;
  pipelineVersion: string;
  generatedAt: string;
  matchId: string | null;
  video: { fileName: string; fingerprint: string; durationSeconds: number; fps: number; width: number; height: number };
  analysedRange: { start: number; end: number };
  rallies: RallyJson[];
  shots: ShotJson[];
  tracks?: { hz: number; t0: number; xy: (number | null)[][] };
  players: PlayerJson[];
  [k: string]: unknown;
}

export const SUPPORTED_ANALYSIS_VERSION = 1;

export class AnalysisFileError extends Error {}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Parse and sanity-check an analysis.json. Unknown extra fields are kept as they are. */
export function parseAnalysis(text: string): AnalysisJson {
  let d: unknown;
  try {
    d = JSON.parse(text);
  } catch {
    throw new AnalysisFileError('This file is not valid JSON.');
  }
  if (!isObj(d) || d.app !== 'court-log-video') throw new AnalysisFileError('This is not a Court Log video analysis (analysis.json).');
  if (typeof d.schemaVersion !== 'number' || d.schemaVersion > SUPPORTED_ANALYSIS_VERSION) {
    throw new AnalysisFileError('This analysis was made by a newer pipeline. Update the beta app first.');
  }
  if (!isObj(d.video) || typeof d.video.fileName !== 'string') throw new AnalysisFileError('The analysis is missing its video details.');
  if (!Array.isArray(d.players) || d.players.length !== 4) throw new AnalysisFileError('The analysis should have exactly 4 players.');
  for (const p of d.players) {
    if (!isObj(p) || typeof p.id !== 'number' || !isObj(p.stats) || !isObj(p.heatmap)) throw new AnalysisFileError('A player entry is incomplete.');
  }
  return {
    ...(d as unknown as AnalysisJson),
    rallies: Array.isArray(d.rallies) ? (d.rallies as RallyJson[]) : [],
    shots: Array.isArray(d.shots) ? (d.shots as ShotJson[]) : [],
    matchId: typeof d.matchId === 'string' ? d.matchId : null,
  };
}

/** Player positions at time t from the downsampled tracks (metres), or null. */
export function positionsAt(a: AnalysisJson, t: number): ([number, number] | null)[] {
  const tr = a.tracks;
  if (!tr || !tr.xy.length) return [null, null, null, null];
  const i = Math.round((t - tr.t0) * tr.hz);
  const row = tr.xy[Math.min(tr.xy.length - 1, Math.max(0, i))] ?? [];
  return [0, 1, 2, 3].map((s) => {
    const x = row[2 * s], y = row[2 * s + 1];
    return x == null || y == null ? null : [x, y];
  });
}

/** Index of the rally containing t, or -1. */
export function rallyAt(rallies: RallyJson[], t: number): number {
  return rallies.findIndex((r) => t >= r.start && t <= r.end);
}

/** Start time of the next rally strictly after t (for "rallies only" playback), or null. */
export function nextRallyStart(rallies: RallyJson[], t: number): number | null {
  const r = rallies.find((x) => x.start > t + 0.05);
  return r ? r.start : null;
}
