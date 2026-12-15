/**
 * Optional cloud sync / backup, behind one small interface.
 *
 * Only a no-op provider ships today. To add one (for example Google Drive or a GitHub Gist):
 *   1. Create src/data/sync/<name>.ts exporting an object that implements SyncProvider.
 *   2. push(): upload the BackupFile JSON (exportBackup() / buildBackup() produce it).
 *   3. pull(): download the latest BackupFile, or null if there is none. The app then runs it
 *      through planJsonImport(store, text, 'merge'), so it gets the same preview, snapshot and
 *      de-duplication as a manual import. Never write to IndexedDB directly from a provider.
 *   4. Keep credentials out of the repo: ask for a token in Settings and store it in the meta table.
 *   5. Register it in SYNC_PROVIDERS below and add tests with a fake network layer.
 */
import type { BackupFile } from './backup';

export interface SyncResult {
  ok: boolean;
  at: string;
  message?: string;
}

export interface SyncProvider {
  readonly id: string;
  readonly name: string;
  /** Whether the provider has what it needs (for example a token) to run. */
  isConfigured(): Promise<boolean>;
  /** Upload a full backup. */
  push(backup: BackupFile): Promise<SyncResult>;
  /** Fetch the latest remote backup, or null if none exists. */
  pull(): Promise<BackupFile | null>;
}

export const noopSyncProvider: SyncProvider = {
  id: 'none',
  name: 'Off (device only)',
  isConfigured: async () => false,
  push: async () => ({ ok: true, at: new Date().toISOString(), message: 'Sync is off; nothing was uploaded.' }),
  pull: async () => null,
};

export const SYNC_PROVIDERS: SyncProvider[] = [noopSyncProvider];
