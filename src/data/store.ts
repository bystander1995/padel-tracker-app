/**
 * The only code that writes to IndexedDB. Every change goes through here so that
 * timestamps, schemaVersion, soft deletes and snapshots are applied consistently.
 */
import { monthKey, todayIso } from '../domain/dates';
import { demoMatches, DEMO_PREFIX } from '../domain/demo';
import { chronological, cleanInput, newId, validateMatch } from '../domain/match';
import {
  CURRENT_SCHEMA_VERSION,
  defaultProfile,
  defaultSettings,
  type AppData,
  type Match,
  type MatchInput,
  type MonthlyGoal,
  type Profile,
  type Settings,
} from '../domain/types';
import { PadelDB, type Snapshot, type SnapshotReason } from './db';
import { MigrationError, migrateData } from './migrations';

export const MAX_SNAPSHOTS = 30;
export const RECENTLY_DELETED_DAYS = 30;
/** Deleting several matches in a row only takes one "before delete" snapshot per window. */
export const DELETE_SNAPSHOT_WINDOW_MS = 10 * 60 * 1000;

export class ValidationError extends Error {
  constructor(public readonly problems: string[]) {
    super(problems.join('; '));
  }
}

export interface OpenReport {
  migratedFrom: number | null;
  dailySnapshotTaken: boolean;
  /** Set when the stored data comes from a newer app version; the app should not write. */
  newerDataVersion: number | null;
}

type MetaKey = 'profile' | 'settings' | 'lastBackupAt' | 'dataVersion' | 'lastDailySnapshot' | 'persistRequested';

export class Store {
  constructor(
    readonly db: PadelDB,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  now(): string {
    return this.clock().toISOString();
  }
  today(): string {
    return todayIso(this.clock());
  }

  // ---------- meta ----------
  async getMeta<T>(key: MetaKey): Promise<T | undefined> {
    return (await this.db.meta.get(key))?.value as T | undefined;
  }
  async setMeta(key: MetaKey, value: unknown): Promise<void> {
    await this.db.meta.put({ key, value });
  }

  // ---------- lifecycle ----------
  /** Run on every app start: migrate stored data if needed, then take the daily snapshot. */
  async open(): Promise<OpenReport> {
    const report: OpenReport = { migratedFrom: null, dailySnapshotTaken: false, newerDataVersion: null };
    await this.db.open();
    let version = await this.getMeta<number>('dataVersion');
    if (version === undefined) {
      // Fresh install, or data written before versioning existed.
      version = (await this.db.matches.count()) > 0 ? 0 : CURRENT_SCHEMA_VERSION;
      if (version === CURRENT_SCHEMA_VERSION) await this.setMeta('dataVersion', version);
    }
    if (version > CURRENT_SCHEMA_VERSION) {
      report.newerDataVersion = version;
      return report;
    }
    if (version < CURRENT_SCHEMA_VERSION) {
      const raw = await this.readRaw();
      await this.saveSnapshot('before-migration', raw as unknown as AppData, version);
      const migrated = migrateData(raw, version, { now: this.now() });
      await this.writeAll(migrated);
      report.migratedFrom = version;
    }
    report.dailySnapshotTaken = await this.dailySnapshot();
    return report;
  }

  private async readRaw(): Promise<Record<string, unknown>> {
    return {
      matches: await this.db.matches.toArray(),
      goals: await this.db.goals.toArray(),
      profile: await this.getMeta('profile'),
      settings: await this.getMeta('settings'),
      lastBackupAt: (await this.getMeta('lastBackupAt')) ?? null,
    };
  }

  // ---------- reads ----------
  async allMatches(): Promise<Match[]> {
    return chronological(await this.db.matches.toArray());
  }
  async activeMatches(): Promise<Match[]> {
    return (await this.allMatches()).filter((m) => m.deletedAt === null);
  }
  /** Soft-deleted matches still inside the restore window, newest deletion first. */
  async recentlyDeleted(): Promise<Match[]> {
    const cutoff = new Date(this.clock().getTime() - RECENTLY_DELETED_DAYS * 86_400_000).toISOString();
    return (await this.db.matches.toArray())
      .filter((m) => m.deletedAt !== null && m.deletedAt >= cutoff)
      .sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!));
  }
  async getGoals(): Promise<MonthlyGoal[]> {
    return this.db.goals.orderBy('month').toArray();
  }
  async getProfile(): Promise<Profile> {
    return (await this.getMeta<Profile>('profile')) ?? defaultProfile();
  }
  async getSettings(): Promise<Settings> {
    return (await this.getMeta<Settings>('settings')) ?? defaultSettings();
  }
  async getLastBackupAt(): Promise<string | null> {
    return (await this.getMeta<string>('lastBackupAt')) ?? null;
  }

  /** Everything the person owns, in a stable order. Used by backups and snapshots. */
  async readAll(): Promise<AppData> {
    return this.db.transaction('r', this.db.matches, this.db.goals, this.db.meta, async () => {
      const matches = (await this.db.matches.toArray()).sort((a, b) =>
        a.date !== b.date ? a.date.localeCompare(b.date) : a.createdAt !== b.createdAt ? a.createdAt.localeCompare(b.createdAt) : a.id.localeCompare(b.id),
      );
      return {
        matches,
        goals: await this.db.goals.orderBy('month').toArray(),
        profile: await this.getProfile(),
        settings: await this.getSettings(),
        lastBackupAt: await this.getLastBackupAt(),
      };
    });
  }

  // ---------- match writes ----------
  async addMatch(input: MatchInput): Promise<Match> {
    const clean = cleanInput(input);
    const problems = validateMatch(clean, { today: this.today(), strictSteps: true });
    if (problems.length) throw new ValidationError(problems);
    const ts = this.now();
    const match: Match = { id: newId(), ...clean, createdAt: ts, updatedAt: ts, deletedAt: null, schemaVersion: CURRENT_SCHEMA_VERSION };
    await this.db.matches.add(match);
    return match;
  }

  async updateMatch(id: string, input: MatchInput): Promise<Match> {
    const existing = await this.db.matches.get(id);
    if (!existing) throw new Error('Match not found');
    const clean = cleanInput(input);
    const problems = validateMatch(clean, { today: this.today(), strictSteps: true });
    if (problems.length) throw new ValidationError(problems);
    const { partner: _p, notes: _n, ...rest } = existing;
    void _p;
    void _n;
    const updated: Match = { ...rest, ...clean, updatedAt: this.now(), schemaVersion: CURRENT_SCHEMA_VERSION };
    await this.db.matches.put(updated);
    return updated;
  }

  /** Soft delete. The match stays in the database (and in backups) with deletedAt set. */
  async deleteMatch(id: string): Promise<void> {
    const latest = await this.db.snapshots.orderBy('id').last();
    const recent =
      latest?.reason === 'before-delete' && this.clock().getTime() - Date.parse(latest.createdAt) < DELETE_SNAPSHOT_WINDOW_MS;
    if (!recent) await this.takeSnapshot('before-delete');
    const ts = this.now();
    const n = await this.db.matches.update(id, { deletedAt: ts, updatedAt: ts });
    if (!n) throw new Error('Match not found');
  }

  async restoreMatch(id: string): Promise<void> {
    const n = await this.db.matches.update(id, { deletedAt: null, updatedAt: this.now() });
    if (!n) throw new Error('Match not found');
  }

  // ---------- goals, profile, settings ----------
  /** Monthly hours target. Past months are read-only. hours <= 0 or null removes the target. */
  async setGoal(month: string, hours: number | null): Promise<void> {
    if (!/^\d{4}-\d{2}$/.test(month)) throw new Error('Invalid month');
    if (month < monthKey(this.today())) throw new Error('Targets for past months cannot be changed');
    if (hours === null || hours <= 0) {
      await this.db.goals.delete(month);
      return;
    }
    await this.db.goals.put({ month, hours: Math.round(hours * 100) / 100, updatedAt: this.now(), schemaVersion: CURRENT_SCHEMA_VERSION });
  }

  async setWeightKg(weightKg: number | null): Promise<void> {
    if (weightKg !== null && (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 300)) {
      throw new ValidationError(['Weight must be between 20 and 300 kg']);
    }
    const p = await this.getProfile();
    await this.setMeta('profile', { ...p, weightKg: weightKg === null ? null : Math.round(weightKg * 10) / 10, schemaVersion: CURRENT_SCHEMA_VERSION });
  }

  async updateSettings(patch: Partial<Omit<Settings, 'schemaVersion'>>): Promise<void> {
    const s = await this.getSettings();
    await this.setMeta('settings', { ...s, ...patch, schemaVersion: CURRENT_SCHEMA_VERSION });
  }

  async markBackedUp(at: string = this.now()): Promise<void> {
    await this.setMeta('lastBackupAt', at);
  }

  // ---------- bulk ----------
  /** Replace everything with `data` (after a snapshot). Used by full restore, snapshot restore and migrations. */
  async replaceAll(data: AppData, reason: SnapshotReason): Promise<void> {
    await this.takeSnapshot(reason);
    await this.writeAll(data);
  }

  /** Add matches (and optionally goals) in one transaction, after a snapshot. */
  async addMany(matches: Match[], goals: MonthlyGoal[] = [], reason: SnapshotReason = 'before-import'): Promise<void> {
    await this.takeSnapshot(reason);
    await this.db.transaction('rw', this.db.matches, this.db.goals, async () => {
      await this.db.matches.bulkAdd(matches);
      if (goals.length) await this.db.goals.bulkPut(goals);
    });
  }

  /** Adds the demo matches (snapshot first). Returns how many were added. */
  async loadDemo(): Promise<number> {
    const existing = new Set((await this.db.matches.toArray()).map((m) => m.id));
    const demo = demoMatches(this.today()).filter((m) => !existing.has(m.id));
    if (demo.length) await this.addMany(demo, [], 'before-demo');
    return demo.length;
  }

  /** Removes only demo matches (ids starting "demo-"), after a snapshot. Real matches are untouched. */
  async removeDemo(): Promise<number> {
    const ids = (await this.db.matches.toArray()).filter((m) => m.id.startsWith(DEMO_PREFIX)).map((m) => m.id);
    if (!ids.length) return 0;
    await this.takeSnapshot('before-demo');
    await this.db.matches.bulkDelete(ids);
    return ids.length;
  }

  async hasDemo(): Promise<boolean> {
    return (await this.db.matches.where('id').startsWith(DEMO_PREFIX).count()) > 0;
  }

  /** Removes all matches, goals and profile. Snapshots are kept so this can be undone. */
  async clearAll(): Promise<void> {
    await this.takeSnapshot('before-clear');
    await this.writeAll({ matches: [], goals: [], profile: defaultProfile(), settings: await this.getSettings(), lastBackupAt: await this.getLastBackupAt() });
  }

  private async writeAll(data: AppData): Promise<void> {
    await this.db.transaction('rw', this.db.matches, this.db.goals, this.db.meta, async () => {
      await this.db.matches.clear();
      await this.db.goals.clear();
      await this.db.matches.bulkAdd(data.matches);
      await this.db.goals.bulkAdd(data.goals);
      await this.setMeta('profile', data.profile);
      await this.setMeta('settings', data.settings);
      await this.setMeta('lastBackupAt', data.lastBackupAt);
      await this.setMeta('dataVersion', CURRENT_SCHEMA_VERSION);
    });
  }

  // ---------- snapshots ----------
  async takeSnapshot(reason: SnapshotReason): Promise<Snapshot> {
    return this.saveSnapshot(reason, await this.readAll(), CURRENT_SCHEMA_VERSION);
  }

  private async saveSnapshot(reason: SnapshotReason, data: AppData, schemaVersion: number): Promise<Snapshot> {
    const snap: Snapshot = {
      createdAt: this.now(),
      reason,
      matchCount: Array.isArray(data.matches) ? data.matches.filter((m) => !m.deletedAt).length : 0,
      schemaVersion,
      data,
    };
    snap.id = await this.db.snapshots.add(snap);
    await this.pruneSnapshots();
    return snap;
  }

  private async pruneSnapshots(): Promise<void> {
    const count = await this.db.snapshots.count();
    if (count <= MAX_SNAPSHOTS) return;
    const excess = await this.db.snapshots.orderBy('id').limit(count - MAX_SNAPSHOTS).primaryKeys();
    await this.db.snapshots.bulkDelete(excess);
  }

  /**
   * Once per calendar day. Skipped when there is nothing to protect, or nothing has changed since
   * the last snapshot, so 30 snapshots always cover 30 distinct states.
   */
  async dailySnapshot(): Promise<boolean> {
    const today = this.today();
    if ((await this.getMeta<string>('lastDailySnapshot')) === today) return false;
    const data = await this.readAll();
    await this.setMeta('lastDailySnapshot', today);
    if (data.matches.length === 0 && data.goals.length === 0 && data.profile.weightKg === null) return false;
    const latest = await this.db.snapshots.orderBy('id').last();
    if (latest && latest.schemaVersion === CURRENT_SCHEMA_VERSION && sameData(latest.data, data)) return false;
    await this.saveSnapshot('daily', data, CURRENT_SCHEMA_VERSION);
    return true;
  }

  /** Newest first, without the data payload. */
  async listSnapshots(): Promise<Omit<Snapshot, 'data'>[]> {
    const all = await this.db.snapshots.orderBy('id').reverse().toArray();
    return all.map(({ data: _d, ...rest }) => {
      void _d;
      return rest;
    });
  }

  async restoreSnapshot(id: number): Promise<void> {
    const snap = await this.db.snapshots.get(id);
    if (!snap) throw new Error('Snapshot not found');
    let data = snap.data;
    if (snap.schemaVersion !== CURRENT_SCHEMA_VERSION) {
      data = migrateData(snap.data, snap.schemaVersion, { now: this.now() });
    }
    await this.replaceAll(data, 'before-restore');
  }

  // ---------- recently deleted window ----------
  /** True if this soft-deleted match can still be restored from the Recently deleted screen. */
  canRestore(m: Match): boolean {
    return m.deletedAt !== null && m.deletedAt >= addDaysIso(this.clock(), -RECENTLY_DELETED_DAYS);
  }
}

function addDaysIso(now: Date, days: number): string {
  return new Date(now.getTime() + days * 86_400_000).toISOString();
}

export function sameData(a: AppData, b: AppData): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export { MigrationError };
