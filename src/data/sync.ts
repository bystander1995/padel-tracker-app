import type { BackupFile } from '../domain/types';

/**
 * Pluggable cloud backup. The app works entirely without one; a provider only
 * ever receives full backup files (the same JSON the Backup button downloads)
 * and must never be the only copy of the data.
 *
 * To add a provider (e.g. Google Drive, a GitHub Gist):
 *  1. Implement this interface in `src/data/sync/<name>.ts`.
 *  2. Keep any tokens in IndexedDB `kv` (never in the backup file).
 *  3. Register it in `syncProviders` below and expose a toggle in Settings.
 *  4. `push` should be called after a successful local backup; `pull` must go
 *     through the normal JSON import preview (merge/replace) so a snapshot is
 *     taken before anything changes.
 */
export interface SyncProvider {
  readonly id: string;
  readonly label: string;
  /** Whether the provider is configured and can be used right now. */
  isAvailable(): Promise<boolean>;
  /** Upload a full backup. Resolves with the remote timestamp. */
  push(backup: BackupFile): Promise<{ syncedAt: string }>;
  /** Download the latest remote backup as JSON text, or null if none exists. */
  pull(): Promise<string | null>;
}

export class NoopSyncProvider implements SyncProvider {
  readonly id = 'none';
  readonly label = 'Off (local backups only)';
  async isAvailable() {
    return false;
  }
  async push(): Promise<{ syncedAt: string }> {
    throw new Error('Cloud sync is not configured');
  }
  async pull(): Promise<string | null> {
    return null;
  }
}

export const syncProviders: SyncProvider[] = [new NoopSyncProvider()];
export const activeSyncProvider: SyncProvider = syncProviders[0]!;
