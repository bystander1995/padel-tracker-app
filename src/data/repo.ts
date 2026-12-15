import { addMonths, monthKey, todayISO } from '../domain/dates';
import type { Match, MatchInput, MonthKey, Profile, Settings } from '../domain/types';
import { validateMatch } from '../domain/validate';
import { getMeta, getProfile, getSettings, patchMeta, readDataset } from './dataset';
import type { PadelDB } from './db';
import { takeSnapshot } from './snapshots';

export const RESTORE_WINDOW_DAYS = 30;

export class ValidationError extends Error {
  constructor(public readonly errors: string[]) {
    super(errors.join('; '));
  }
}

function clean(input: MatchInput): MatchInput {
  const out: MatchInput = {
    date: input.date,
    setsPlayed: input.setsPlayed,
    setsWon: input.setsWon,
    hours: input.hours,
    opponentRating: input.opponentRating || null,
    performanceRating: input.performanceRating || null,
  };
  const partner = input.partner?.trim();
  const notes = input.notes?.trim();
  if (partner) out.partner = partner;
  if (notes) out.notes = notes;
  return out;
}

export function newId(): string {
  return crypto.randomUUID();
}

export function buildMatch(input: MatchInput, now: Date = new Date()): Match {
  const iso = now.toISOString();
  return { id: newId(), ...clean(input), createdAt: iso, updatedAt: iso, deletedAt: null };
}

export async function addMatch(db: PadelDB, raw: MatchInput, now: Date = new Date()): Promise<Match> {
  const input = clean(raw);
  const errors = validateMatch(input, todayISO(now));
  if (errors.length) throw new ValidationError(errors);
  const m = buildMatch(input, now);
  await db.matches.add(m);
  return m;
}

export async function updateMatch(db: PadelDB, id: string, raw: MatchInput, now: Date = new Date()): Promise<Match> {
  const input = clean(raw);
  const errors = validateMatch(input, todayISO(now));
  if (errors.length) throw new ValidationError(errors);
  return db.transaction('rw', db.matches, async () => {
    const existing = await db.matches.get(id);
    if (!existing) throw new Error('Match not found');
    const { partner: _p, notes: _n, ...base } = existing;
    const updated: Match = { ...base, ...clean(input), updatedAt: now.toISOString() };
    await db.matches.put(updated);
    return updated;
  });
}

/** Soft delete: the row stays forever; only `deletedAt` is set. */
export async function softDeleteMatch(db: PadelDB, id: string, now: Date = new Date()): Promise<void> {
  await takeSnapshot(db, 'delete', now);
  const iso = now.toISOString();
  await db.matches.update(id, { deletedAt: iso, updatedAt: iso });
}

export async function restoreMatch(db: PadelDB, id: string, now: Date = new Date()): Promise<void> {
  await db.matches.update(id, { deletedAt: null, updatedAt: now.toISOString() });
}

export async function recentlyDeleted(db: PadelDB, now: Date = new Date()): Promise<Match[]> {
  const cutoff = new Date(now.getTime() - RESTORE_WINDOW_DAYS * 86_400_000).toISOString();
  const all = await db.matches.toArray();
  return all
    .filter((m) => m.deletedAt && m.deletedAt >= cutoff)
    .sort((a, b) => b.deletedAt!.localeCompare(a.deletedAt!));
}

/** Goals can be set for the current and future months only. hours ≤ 0 clears it. */
export async function setGoal(db: PadelDB, month: MonthKey, hours: number | null, now: Date = new Date()): Promise<void> {
  if (month < monthKey(todayISO(now))) throw new Error('Past months are read-only');
  if (hours === null || !(hours > 0)) await db.goals.delete(month);
  else await db.goals.put({ month, hours });
}

export function isGoalEditable(month: MonthKey, now: Date = new Date()): boolean {
  return month >= monthKey(todayISO(now));
}

export { addMonths };

export async function setProfile(db: PadelDB, patch: Partial<Profile>): Promise<void> {
  await db.transaction('rw', db.kv, async () => {
    const p = await getProfile(db);
    await db.kv.put({ key: 'profile', value: { ...p, ...patch } });
  });
}

export async function setSettings(db: PadelDB, patch: Partial<Settings>): Promise<void> {
  await db.transaction('rw', db.kv, async () => {
    const s = await getSettings(db);
    await db.kv.put({ key: 'settings', value: { ...s, ...patch } });
  });
}

/**
 * Wipe matches, goals and profile. Snapshots are kept (so this can be undone
 * from Settings → Restore). The UI downloads a backup before calling this.
 */
export async function clearAllData(db: PadelDB, now: Date = new Date()): Promise<void> {
  await takeSnapshot(db, 'clear', now);
  await db.transaction('rw', [db.matches, db.goals, db.kv], async () => {
    await db.matches.clear();
    await db.goals.clear();
    await db.kv.delete('profile');
  });
}

export { getMeta, patchMeta, readDataset };
