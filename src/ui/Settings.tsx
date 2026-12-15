import { useLiveQuery } from 'dexie-react-hooks';
import { useEffect, useState } from 'react';
import { SCHEMA_VERSION } from '../domain/types';
import { loadDemoData } from '../data/demo';
import { clearAllData, recentlyDeleted, restoreMatch, RESTORE_WINDOW_DAYS } from '../data/repo';
import { listSnapshots, MAX_SNAPSHOTS, restoreSnapshot, takeSnapshot } from '../data/snapshots';
import { ensurePersistentStorage, storageEstimate, type PersistStatus } from '../data/storage';
import { activeSyncProvider } from '../data/sync';
import { runBackup } from './backupActions';
import { Card, Sheet, useToast } from './components';
import { MatchItem } from './Dashboard';
import { db, useMeta } from './hooks';
import { ImportSheet } from './ImportSheet';
import { WeightForm } from './CaloriesTab';

const REASON: Record<string, string> = {
  daily: 'Daily', import: 'Before import', clear: 'Before clear', delete: 'Before delete', migration: 'Before upgrade',
  restore: 'Before restore', demo: 'Before demo data', manual: 'Manual',
};
const when = (iso: string) => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

function ClearSheet({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [word, setWord] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Sheet title="Clear all data" onClose={onClose}>
      <p>This removes every match, goal and your weight from this device. A backup file is downloaded first, and a snapshot is kept so you can restore from Settings.</p>
      <div className="field">
        <label htmlFor="confirm-delete">Type DELETE to confirm</label>
        <input id="confirm-delete" type="text" autoCapitalize="characters" autoComplete="off" value={word} onChange={(e) => setWord(e.target.value)} />
      </div>
      <button
        className="pill danger"
        style={{ width: '100%' }}
        disabled={word !== 'DELETE' || busy}
        onClick={async () => {
          setBusy(true);
          await runBackup({ csv: false });
          await clearAllData(db());
          toast({ text: 'All data cleared — backup downloaded' });
          onClose();
        }}
      >
        Download backup & clear
      </button>
    </Sheet>
  );
}

export function Settings({ persist, onPersist, onClose }: { persist: PersistStatus | null; onPersist: (p: PersistStatus) => void; onClose: () => void }) {
  const toast = useToast();
  const meta = useMeta();
  const snapshots = useLiveQuery(() => listSnapshots(db()), []) ?? [];
  const deleted = useLiveQuery(() => recentlyDeleted(db()), []) ?? [];
  const [sheet, setSheet] = useState<'import' | 'clear' | null>(null);
  const [usage, setUsage] = useState<string | null>(null);

  useEffect(() => {
    void storageEstimate().then((e) => e && setUsage(`${(e.usage / 1024 / 1024).toFixed(1)} MB used`));
    window.scrollTo(0, 0);
  }, []);

  return (
    <div className="stack">
      <div className="row between">
        <button className="pill small" onClick={onClose}>‹ Back</button>
        <h2>Settings</h2>
        <span style={{ width: 70 }} />
      </div>

      <Card title="Backup">
        <p className="small muted" style={{ marginTop: -6 }}>
          Last backup: <b>{meta.lastBackupAt ? when(meta.lastBackupAt) : 'never'}</b>
        </p>
        <div className="grid2">
          <button className="pill primary" onClick={async () => { await runBackup(); toast({ text: 'Backup downloaded (JSON + CSV)' }); }}>Backup</button>
          <button className="pill" onClick={() => setSheet('import')}>Import…</button>
        </div>
        <p className="small muted">Save the JSON file somewhere off your phone (Drive, email). It restores everything.</p>
      </Card>

      <Card title="Storage">
        <ul className="list-plain">
          <li>
            <span>Storage protected</span>
            <b className={persist === 'granted' ? 'up' : 'down'}>{persist === null ? '…' : persist === 'granted' ? 'Yes' : persist === 'unsupported' ? 'Not supported' : 'No'}</b>
          </li>
          {persist === 'denied' && (
            <li>
              <span className="small muted">The browser may clear data under storage pressure. Installing to the home screen usually enables protection.</span>
              <button className="pill small" onClick={async () => onPersist(await ensurePersistentStorage())}>Ask again</button>
            </li>
          )}
          {usage && <li><span>On this device</span><span className="mono small">{usage}</span></li>}
          <li><span>Data format</span><span className="mono small">schema v{SCHEMA_VERSION}</span></li>
          <li><span>Cloud sync</span><span className="small muted">{activeSyncProvider.label}</span></li>
        </ul>
      </Card>

      <Card title="Weight">
        <WeightForm />
      </Card>

      <Card title="Restore from snapshot" extra={<span className="chip">{snapshots.length}/{MAX_SNAPSHOTS}</span>}>
        <p className="small muted" style={{ marginTop: -6 }}>Saved automatically each day and before imports, deletes, clears and upgrades.</p>
        {snapshots.length === 0 ? (
          <p className="small muted">No snapshots yet.</p>
        ) : (
          <ul className="list-plain">
            {snapshots.map((s) => (
              <li key={s.id}>
                <span>
                  <b>{when(s.createdAt)}</b>
                  <br />
                  <span className="small muted">{REASON[s.reason] ?? s.reason} · {s.matchCount} matches</span>
                </span>
                <button
                  className="pill small"
                  onClick={async () => {
                    if (!confirm(`Restore the snapshot from ${when(s.createdAt)} (${s.matchCount} matches)? Your current data is snapshotted first.`)) return;
                    await restoreSnapshot(db(), s.id!);
                    toast({ text: 'Snapshot restored' });
                  }}
                >
                  Restore
                </button>
              </li>
            ))}
          </ul>
        )}
        <button className="pill small ghost" style={{ marginTop: 8 }} onClick={async () => toast({ text: (await takeSnapshot(db(), 'manual')) ? 'Snapshot saved' : 'Nothing new to snapshot' })}>
          Take snapshot now
        </button>
      </Card>

      <Card title="Recently deleted" extra={<span className="chip">{RESTORE_WINDOW_DAYS} days</span>}>
        {deleted.length === 0 ? (
          <p className="small muted">Nothing deleted recently.</p>
        ) : (
          <ul className="list-plain">
            {deleted.map((m) => (
              <div key={m.id} className="row" style={{ alignItems: 'flex-start', flexWrap: 'nowrap' }}>
                <div style={{ flex: 1 }}><MatchItem m={m} /></div>
                <button className="link-btn" style={{ marginTop: 10 }} onClick={async () => { await restoreMatch(db(), m.id); toast({ text: 'Match restored' }); }}>Restore</button>
              </div>
            ))}
          </ul>
        )}
      </Card>

      <Card title="Demo data">
        <p className="small muted" style={{ marginTop: -6 }}>Adds 60 sample matches so you can try the charts. A snapshot is taken first, and the demo matches can be removed by restoring it.</p>
        <button
          className="pill"
          onClick={async () => {
            if (!confirm('Add 60 demo matches to your data?')) return;
            const n = await loadDemoData(db());
            toast({ text: `Loaded ${n} demo matches` });
          }}
        >
          Load demo data
        </button>
      </Card>

      <Card title="Danger zone">
        <button className="pill danger" onClick={() => setSheet('clear')}>Clear all data…</button>
      </Card>

      <p className="small muted" style={{ textAlign: 'center' }}>Padel Performance · everything stays on this device</p>

      {sheet === 'import' && <ImportSheet onClose={() => setSheet(null)} />}
      {sheet === 'clear' && <ClearSheet onClose={() => setSheet(null)} />}
    </div>
  );
}
