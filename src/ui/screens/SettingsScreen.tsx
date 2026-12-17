import { DB_NAME, IS_BETA } from '../../flavour';
import { useCallback, useEffect, useState } from 'react';
import type { Snapshot } from '../../data/db';
import { isPersisted, requestPersistence } from '../../data/persist';
import { SYNC_PROVIDERS } from '../../data/sync';
import { kgToLb } from '../../domain/calories';
import { formatUkDateTime } from '../../domain/dates';
import { CURRENT_SCHEMA_VERSION, type Match } from '../../domain/types';
import { useBackup } from '../actions';
import { useApp } from '../AppContext';
import { ImportPanel } from '../components/ImportPanel';
import { MatchRow } from '../components/MatchHistory';
import { WeightForm } from '../components/WeightForm';

const REASON: Record<Snapshot['reason'], string> = {
  daily: 'Daily', 'before-import': 'Before import', 'before-clear': 'Before clear all', 'before-delete': 'Before delete',
  'before-migration': 'Before update', 'before-restore': 'Before restore', 'before-demo': 'Before demo data', manual: 'Manual',
};

export function SettingsScreen() {
  const { store, matches, profile, settings, lastBackupAt, run, toast } = useApp();
  const backup = useBackup();
  const [persisted, setPersisted] = useState<boolean | null | undefined>(undefined);
  const [snaps, setSnaps] = useState<Omit<Snapshot, 'data'>[]>([]);
  const [deleted, setDeleted] = useState<Match[]>([]);
  const [hasDemo, setHasDemo] = useState(false);
  const [confirmSnap, setConfirmSnap] = useState<number | null>(null);
  const [clearText, setClearText] = useState('');
  const [editWeight, setEditWeight] = useState(false);

  const refresh = useCallback(async () => {
    setSnaps(await store.listSnapshots());
    setDeleted(await store.recentlyDeleted());
    setHasDemo(await store.hasDemo());
  }, [store]);

  useEffect(() => {
    void refresh();
    void isPersisted().then(setPersisted);
  }, [refresh, matches]);

  const restoreSnap = async (id: number) => {
    await run((s) => s.restoreSnapshot(id));
    setConfirmSnap(null);
    toast('Snapshot restored. Your previous data was snapshotted first.');
    await refresh();
  };

  const clearAll = async () => {
    const out = await backup();
    if (!out) return toast('Backup failed, so nothing was cleared.');
    await run((s) => s.clearAll());
    setClearText('');
    toast('All data cleared. A backup was downloaded and a snapshot kept.');
    await refresh();
  };

  return (
    <>
      <section className="card" aria-labelledby="st-h">
        <h2 id="st-h">Storage</h2>
        <div className="list-item">
          <div className="grow">Storage protected</div>
          {persisted === undefined ? <span className="muted">…</span> : (
            <span className={`pill-status ${persisted ? 'yes' : 'no'}`}>{persisted === null ? 'unknown' : persisted ? 'yes' : 'no'}</span>
          )}
        </div>
        {persisted === false && (
          <>
            <p className="small muted">
              The browser hasn’t promised to keep this data. Installing the app to your home screen usually fixes this. Back up regularly either way.
            </p>
            <button className="btn small" onClick={async () => setPersisted(await requestPersistence())}>Ask again</button>
          </>
        )}
        <p className="small muted">Data stays on this device only. Format version {CURRENT_SCHEMA_VERSION}.</p>
      </section>

      <section className="card" aria-labelledby="bk-h">
        <h2 id="bk-h">Backup</h2>
        <p className="small">Last backup: <b>{lastBackupAt ? formatUkDateTime(lastBackupAt) : 'never'}</b></p>
        <button className="btn primary block" onClick={() => void backup()}>Back up now (JSON + CSV)</button>
        <p className="small muted">Save the files somewhere other than this phone, such as Google Drive or email.</p>
      </section>

      <section className="card" aria-labelledby="im-h">
        <h2 id="im-h">Import</h2>
        <ImportPanel />
      </section>

      <section className="card" aria-labelledby="sn-h">
        <h2 id="sn-h">Restore from snapshot</h2>
        <p className="small muted">Automatic copies taken daily and before imports, deletes and clears. The last 30 are kept.</p>
        {!snaps.length && <p className="empty">No snapshots yet.</p>}
        {snaps.map((s) => (
          <div className="list-item" key={s.id}>
            <div className="grow">
              <div>{formatUkDateTime(s.createdAt)}</div>
              <div className="small muted">{REASON[s.reason]} · {s.matchCount} match{s.matchCount === 1 ? '' : 'es'}</div>
            </div>
            {confirmSnap === s.id ? (
              <div className="btn-row">
                <button className="btn small danger" onClick={() => void restoreSnap(s.id!)}>Restore</button>
                <button className="btn small ghost" onClick={() => setConfirmSnap(null)}>Cancel</button>
              </div>
            ) : (
              <button className="btn small" onClick={() => setConfirmSnap(s.id!)}>Restore…</button>
            )}
          </div>
        ))}
      </section>

      <section className="card" aria-labelledby="rd-h">
        <h2 id="rd-h">Recently deleted</h2>
        <p className="small muted">Deleted matches can be restored for 30 days.</p>
        {!deleted.length && <p className="empty">Nothing deleted recently.</p>}
        {deleted.map((m) => (
          <MatchRow
            key={m.id}
            m={m}
            actions={<button className="btn small" onClick={async () => { await run((s) => s.restoreMatch(m.id)); toast('Match restored'); await refresh(); }}>Restore</button>}
          />
        ))}
      </section>

      <section className="card" aria-labelledby="pr-h">
        <h2 id="pr-h">Weight</h2>
        {profile?.weightKg && !editWeight ? (
          <div className="list-item">
            <div className="grow">{settings?.weightUnit === 'lb' ? `${Math.round(kgToLb(profile.weightKg))} lb` : `${profile.weightKg} kg`}</div>
            <button className="btn small" onClick={() => setEditWeight(true)}>Change</button>
          </div>
        ) : (
          <WeightForm onDone={() => setEditWeight(false)} />
        )}
        <p className="small muted">Used only for calorie estimates.</p>
      </section>

      <section className="card" aria-labelledby="dm-h">
        <h2 id="dm-h">Demo data</h2>
        <p className="small muted">Adds about 60 made-up matches so you can see the charts. Your own matches are kept, and you can remove the demo ones later.</p>
        <div className="btn-row">
          <button className="btn" onClick={async () => { const n = await run((s) => s.loadDemo()); if (n !== undefined) toast(n ? `Loaded ${n} demo matches` : 'Demo data is already loaded'); }}>Load demo data</button>
          {hasDemo && <button className="btn" onClick={async () => { const n = await run((s) => s.removeDemo()); if (n !== undefined) toast(`Removed ${n} demo matches`); }}>Remove demo data</button>}
        </div>
      </section>

      <section className="card" aria-labelledby="sy-h">
        <h2 id="sy-h">Cloud sync</h2>
        <p className="small">{SYNC_PROVIDERS[0]!.name}. Cloud backup isn’t set up yet; use Back up now to keep copies.</p>
      </section>

      <section className="card" aria-labelledby="dz-h" style={{ borderColor: 'var(--loss)' }}>
        <h2 id="dz-h">Clear all data</h2>
        <p className="small">Removes every match, target and your weight from this device. A backup file downloads first, and a snapshot is kept.</p>
        <label htmlFor="clear" className="small">Type <b className="mono">DELETE</b> to confirm</label>
        <input id="clear" className="input" autoComplete="off" autoCapitalize="characters" value={clearText} onChange={(e) => setClearText(e.target.value)} />
        <button className="btn danger block" style={{ marginTop: 10 }} disabled={clearText !== 'DELETE'} onClick={() => void clearAll()}>Clear all data</button>
      </section>

      <p className="small muted" style={{ textAlign: 'center' }}>{IS_BETA ? `Court Log Video BETA · database ${DB_NAME}` : 'Padel Performance'} · v{__APP_VERSION__}</p>
    </>
  );
}
