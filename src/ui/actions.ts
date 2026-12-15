import { useCallback } from 'react';
import { exportBackup } from '../data/backup';
import { useApp } from './AppContext';
import { downloadText } from './download';

/** One-tap backup: downloads the JSON and the CSV, then records the backup time. */
export function useBackup() {
  const { store, reload, toast } = useApp();
  return useCallback(async () => {
    try {
      const out = await exportBackup(store);
      downloadText(out.jsonName, out.json, 'application/json');
      // A small gap helps browsers that block a second download fired in the same tick.
      await new Promise((r) => setTimeout(r, 400));
      downloadText(out.csvName, out.csv, 'text/csv');
      await reload();
      toast('Backup downloaded (JSON + CSV)');
      return out;
    } catch (e) {
      toast(`Backup failed: ${e instanceof Error ? e.message : String(e)}`);
      return undefined;
    }
  }, [store, reload, toast]);
}
