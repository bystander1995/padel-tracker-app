import { newId } from '../domain/match';
import { parseAnalysis, type AnalysisJson } from './analysis';
import { VideoDB, type PointEnding, type PointOutcome, type PointTag, type VideoAnalysis } from './db';

export interface VideoBackup {
  app: 'court-log-video-backup';
  version: 1;
  exportedAt: string;
  analyses: VideoAnalysis[];
  tags: PointTag[];
}

/** All writes to video data go through here. Nothing is ever overwritten silently. */
export type TagPatch = { outcome?: PointOutcome | null; ending?: PointEnding | null; lastShotBy?: number | null; starred?: boolean };

export class VideoStore {
  constructor(public db: VideoDB, private clock: () => Date = () => new Date()) {}

  private now(): string {
    return this.clock().toISOString();
  }

  async list(): Promise<VideoAnalysis[]> {
    const all = await this.db.analyses.orderBy('importedAt').reverse().toArray();
    return all.filter((a) => !a.deletedAt && !a.supersededBy);
  }

  async forMatch(matchId: string): Promise<VideoAnalysis[]> {
    return (await this.db.analyses.where('matchId').equals(matchId).toArray()).filter((a) => !a.deletedAt && !a.supersededBy);
  }

  get(id: string) {
    return this.db.analyses.get(id);
  }

  /**
   * Import an analysis.json and attach it to a match. If the same video was imported for that match
   * before, the earlier record is kept and marked superseded (your me/partner choice and tags carry over).
   */
  async importAnalysis(text: string, matchId: string | null, sourceFileName: string): Promise<VideoAnalysis> {
    const data: AnalysisJson = parseAnalysis(text);
    const at = this.now();
    return this.db.transaction('rw', this.db.analyses, this.db.tags, async () => {
      const previous = (await this.db.analyses.toArray()).find(
        (a) => !a.deletedAt && !a.supersededBy && a.matchId === matchId && a.data.video.fingerprint === data.video.fingerprint,
      );
      const me = data.players.find((p) => p.role === 'me')?.id ?? previous?.meId ?? null;
      const partner = data.players.find((p) => p.role === 'partner')?.id ?? previous?.partnerId ?? null;
      const rec: VideoAnalysis = {
        id: newId(), matchId, importedAt: at, updatedAt: at, sourceFileName, meId: me, partnerId: partner,
        rightHanded: previous?.rightHanded ?? {}, supersededBy: null, deletedAt: null, data, schemaVersion: 1,
      };
      await this.db.analyses.add(rec);
      if (previous) {
        await this.db.analyses.update(previous.id, { supersededBy: rec.id, updatedAt: at });
        // Copy tags whose point still exists (matched by start time), leaving the old ones in place.
        const oldTags = await this.db.tags.where('analysisId').equals(previous.id).toArray();
        for (const t of oldTags) {
          const k = data.rallies.findIndex((r) => Math.abs(r.start - t.start) < 1.5);
          if (k >= 0) await this.db.tags.add({ ...t, id: `${rec.id}:${k}`, analysisId: rec.id, rallyIndex: k, start: data.rallies[k]!.start, end: data.rallies[k]!.end });
        }
      }
      return rec;
    });
  }

  async setPlayers(id: string, meId: number | null, partnerId: number | null): Promise<void> {
    if (meId !== null && meId === partnerId) throw new Error('You and your partner must be different players.');
    await this.db.analyses.update(id, { meId, partnerId, updatedAt: this.now() });
  }

  async attachToMatch(id: string, matchId: string | null): Promise<void> {
    await this.db.analyses.update(id, { matchId, updatedAt: this.now() });
  }

  /** Soft delete: the record stays in the database (and in backups) and can be restored. */
  async remove(id: string): Promise<void> {
    await this.db.analyses.update(id, { deletedAt: this.now(), updatedAt: this.now() });
  }

  async restore(id: string): Promise<void> {
    await this.db.analyses.update(id, { deletedAt: null, updatedAt: this.now() });
  }

  async tags(analysisId: string): Promise<PointTag[]> {
    return this.db.tags.where('analysisId').equals(analysisId).toArray();
  }

  async tagPoint(a: VideoAnalysis, rallyIndex: number, patch: TagPatch): Promise<PointTag> {
    const r = a.data.rallies[rallyIndex];
    if (!r) throw new Error('No such point.');
    const id = `${a.id}:${rallyIndex}`;
    return this.db.transaction('rw', this.db.tags, async () => {
      const cur = await this.db.tags.get(id);
      const next: PointTag = {
        id, analysisId: a.id, rallyIndex, start: r.start, end: r.end,
        outcome: cur?.outcome ?? null, ending: cur?.ending ?? null, lastShotBy: cur?.lastShotBy ?? null, starred: cur?.starred ?? false,
        ...patch, updatedAt: this.now(),
      };
      await this.db.tags.put(next);
      return next;
    });
  }

  async exportBackup(): Promise<VideoBackup> {
    return { app: 'court-log-video-backup', version: 1, exportedAt: this.now(), analyses: await this.db.analyses.toArray(), tags: await this.db.tags.toArray() };
  }

  /** Merge a video backup: adds records that aren't here yet; never replaces existing ones. */
  async importBackup(text: string): Promise<{ added: number; skipped: number }> {
    const b = JSON.parse(text) as VideoBackup;
    if (b.app !== 'court-log-video-backup' || b.version !== 1) throw new Error('This is not a Court Log video backup.');
    let added = 0, skipped = 0;
    await this.db.transaction('rw', this.db.analyses, this.db.tags, async () => {
      for (const a of b.analyses) {
        if (await this.db.analyses.get(a.id)) skipped++;
        else { await this.db.analyses.add(a); added++; }
      }
      for (const t of b.tags) if (!(await this.db.tags.get(t.id))) await this.db.tags.add(t);
    });
    return { added, skipped };
  }
}

/** Summary of your point tags: won/lost and how points ended. */
export function tagSummary(tags: PointTag[]) {
  const s = { won: 0, lost: 0, winners: 0, forced: 0, unforced: 0, tagged: 0, starred: 0 };
  for (const t of tags) {
    if (t.outcome || t.ending) s.tagged++;
    if (t.starred) s.starred++;
    if (t.outcome === 'won') s.won++;
    if (t.outcome === 'lost') s.lost++;
    if (t.ending === 'winner') s.winners++;
    if (t.ending === 'forced') s.forced++;
    if (t.ending === 'unforced') s.unforced++;
  }
  return s;
}
